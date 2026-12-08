/**
 * EXIT 8 — Facebook Resolvers
 * 1. getFbVideoInfo Direct Scraper (timeout 10s, sem browser)
 * 2. fg-senna HTTP Provider (backend1.tioo.eu.org/fbdown, cliente limpo 15s + retry)
 * 3. yt-dlp fallback (tenta sem cookies e depois com cookies se existir, timeout 22s)
 */

const path = require('path');
const fs = require('fs');
const {
  sanitizeLogText,
  validateSocialUrl,
  resolveRedirects,
  fetchCleanJson,
  downloadSocialFile,
  ensureWhatsAppVideo,
  createTempCookiesCopy,
  classifySocialErrors
} = require('./socialUtils');

class FacebookResolvers {
  constructor(config, spawnProcessFn) {
    this.config = config;
    this.spawnProcess = spawnProcessFn;
  }

  async resolve(url, uniqueId, tempDir) {
    const errors = [];
    const safeUrl = validateSocialUrl(url);
    console.log(`[FB-DL] [${uniqueId}] A iniciar resolução...`);

    const targetUrl = await resolveRedirects(safeUrl, { timeoutMs: 5000, maxRedirects: 5 });

    // TIER 1: getFbVideoInfo Direct Scraper
    try {
      console.log(`[FB-DL] [Tier 1] Scraper direto getFbVideoInfo...`);
      const { getFbVideoInfo } = require('fb-downloader-scrapper');
      if (typeof getFbVideoInfo === 'function') {
        const fbRes = await Promise.race([
          getFbVideoInfo(targetUrl),
          new Promise((_, reject) => setTimeout(() => reject(new Error('SOCIAL_DOWNLOAD_TIMEOUT: Timeout 10s')), 10000))
        ]);

        const streamUrl = fbRes?.hd || fbRes?.sd || fbRes?.url;
        if (streamUrl && String(streamUrl).startsWith('http')) {
          const rawPath = path.join(tempDir, `${uniqueId}_fb1_raw.bin`);
          const detected = await downloadSocialFile(streamUrl, rawPath, {
            timeoutMs: 35000,
            maxBytes: (this.config.limits?.maxMp4SizeMb || 35) * 1024 * 1024
          });

          let finalPath = path.join(tempDir, `${uniqueId}_fb1.${detected.ext}`);
          fs.renameSync(rawPath, finalPath);
          if (detected.isVideo) {
            finalPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, finalPath, '[FB-DL]');
          }

          console.log(`[FB-DL] Sucesso via Tier 1 (direct scraper)!`);
          return {
            source: 'fb-direct',
            isCarousel: false,
            items: [{
              path: finalPath,
              mimetype: detected.isVideo ? 'video/mp4' : detected.mimetype,
              isVideo: detected.isVideo
            }],
            title: fbRes.title || 'Facebook Video'
          };
        }
      }
      throw new Error('Nenhum stream retornado pelo Tier 1.');
    } catch (err) {
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.warn(`[FB-DL] Tier 1 falhou (${msg}). A avançar para Tier 2...`);
      errors.push(`Tier1: ${msg}`);
    }

    // TIER 2: fg-senna HTTP Provider (backend1.tioo.eu.org/fbdown)
    try {
      console.log(`[FB-DL] [Tier 2] HTTP provider (fbdown)...`);
      let fbData = null;
      let mediaUrl = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        fbData = await fetchCleanJson(`https://backend1.tioo.eu.org/fbdown?url=${encodeURIComponent(targetUrl)}`, {
          timeoutMs: 15000
        });
        mediaUrl = fbData?.HD || fbData?.hd || fbData?.Normal_video || fbData?.normal_video || fbData?.sd || fbData?.url ||
          fbData?.data?.HD || fbData?.data?.Normal_video || fbData?.data?.url ||
          fbData?.result?.HD || fbData?.result?.Normal_video || fbData?.result?.url;
        if (mediaUrl && String(mediaUrl).startsWith('http')) break;
        if (attempt < 2) await new Promise((r) => setTimeout(r, 1200));
      }

      if (mediaUrl && String(mediaUrl).startsWith('http')) {
        const rawPath = path.join(tempDir, `${uniqueId}_fb2_raw.bin`);
        const detected = await downloadSocialFile(mediaUrl, rawPath, {
          timeoutMs: 35000,
          maxBytes: (this.config.limits?.maxMp4SizeMb || 35) * 1024 * 1024
        });

        let finalPath = path.join(tempDir, `${uniqueId}_fb2.${detected.ext}`);
        fs.renameSync(rawPath, finalPath);
        if (detected.isVideo) {
          finalPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, finalPath, '[FB-DL]');
        }

        console.log(`[FB-DL] Sucesso via Tier 2 (fbdown)!`);
        return {
          source: 'fg-senna',
          isCarousel: false,
          items: [{
            path: finalPath,
            mimetype: detected.isVideo ? 'video/mp4' : detected.mimetype,
            isVideo: detected.isVideo
          }],
          title: 'Facebook Video'
        };
      }
      throw new Error('Nenhum stream válido retornado pelo Tier 2.');
    } catch (err) {
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.warn(`[FB-DL] Tier 2 falhou (${msg}). A avançar para Tier 3...`);
      errors.push(`Tier2: ${msg}`);
    }

    // TIER 3: yt-dlp Fallback (tenta sem cookies e depois com cookies se existir)
    const cleanupTier3 = () => {
      try {
        for (const f of fs.readdirSync(tempDir)) {
          if (f.startsWith(`${uniqueId}_fb3_`)) {
            try { fs.unlinkSync(path.join(tempDir, f)); } catch {}
          }
        }
      } catch {}
    };

    try {
      console.log(`[FB-DL] [Tier 3] yt-dlp fallback...`);
      const outputTemplate = path.join(tempDir, `${uniqueId}_fb3_%(autonumber)s.%(ext)s`);
      const baseArgs = [
        '--no-warnings',
        '--geo-bypass',
        '--force-ipv4',
        '--no-check-certificates',
        '--socket-timeout', '12',
        '-f', 'b[ext=mp4]/best[ext=mp4]/bv*[vcodec^=avc]+ba/b',
        '--merge-output-format', 'mp4',
        '-o', outputTemplate
      ];

      let files = [];
      let lastYtErr = null;
      try {
        await this.spawnProcess(this.config.ytdlpPath, [...baseArgs, targetUrl], { timeoutMs: 22000 });
        files = fs.readdirSync(tempDir).filter((f) => f.startsWith(`${uniqueId}_fb3_`));
      } catch (e) {
        lastYtErr = e;
      }

      if (files.length === 0 && fs.existsSync(this.config.cookiesPath)) {
        const tempCookies = createTempCookiesCopy(this.config.cookiesPath, tempDir, uniqueId);
        try {
          await this.spawnProcess(this.config.ytdlpPath, [...baseArgs, '--cookies', tempCookies, targetUrl], { timeoutMs: 22000 });
          files = fs.readdirSync(tempDir).filter((f) => f.startsWith(`${uniqueId}_fb3_`));
        } catch (e) {
          lastYtErr = e;
        } finally {
          if (tempCookies) { try { fs.unlinkSync(tempCookies); } catch {} }
        }
      }

      if (files.length > 0) {
        let fullPath = path.join(tempDir, files[0]);
        fullPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, fullPath, '[FB-DL]');
        console.log(`[FB-DL] Sucesso via Tier 3 (yt-dlp)!`);
        return {
          source: 'local-ytdlp',
          isCarousel: false,
          items: [{
            path: fullPath,
            mimetype: 'video/mp4',
            isVideo: true
          }],
          title: 'Facebook Video'
        };
      }
      throw lastYtErr || new Error('Nenhum ficheiro gerado pelo yt-dlp.');
    } catch (err) {
      cleanupTier3();
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.error(`[FB-DL] Tier 3 falhou: ${msg}`);
      errors.push(`Tier3: ${msg}`);
    }

    throw classifySocialErrors(errors, 'Facebook');
  }
}

module.exports = FacebookResolvers;
