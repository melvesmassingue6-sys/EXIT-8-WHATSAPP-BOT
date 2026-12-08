/**
 * EXIT 8 — Instagram Resolvers
 * 1. fg-senna HTTP Provider (backend1.tioo.eu.org/igdl, cliente limpo 15s + retry)
 * 2. instagram-url-direct (timeout 8s)
 * 3. yt-dlp fallback (tenta sem cookies e com cookies se disponível, timeout 22s)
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

class InstagramResolvers {
  constructor(config, spawnProcessFn) {
    this.config = config;
    this.spawnProcess = spawnProcessFn;
  }

  async _downloadAndProcessItems(itemsList, uniqueId, tempDir) {
    const downloadedItems = [];
    const itemsToDownload = itemsList.slice(0, 10);

    try {
      for (let i = 0; i < itemsToDownload.length; i++) {
        const item = itemsToDownload[i];
        const mediaUrl = item.url || item.dl_url || item.download_url;
        if (!mediaUrl || !String(mediaUrl).startsWith('http')) continue;

        const rawPath = path.join(tempDir, `${uniqueId}_ig_raw_${i}.bin`);
        const detected = await downloadSocialFile(mediaUrl, rawPath, {
          timeoutMs: 35000,
          maxBytes: (this.config.limits?.maxMp4SizeMb || 35) * 1024 * 1024,
          minBytes: 1500
        });

        let finalPath = path.join(tempDir, `${uniqueId}_ig_${i}.${detected.ext}`);
        fs.renameSync(rawPath, finalPath);

        if (detected.isVideo) {
          finalPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, finalPath, '[IG-DL]');
        }

        downloadedItems.push({
          path: finalPath,
          mimetype: detected.isVideo ? 'video/mp4' : detected.mimetype,
          isVideo: detected.isVideo
        });
      }
      return downloadedItems;
    } catch (err) {
      for (const item of downloadedItems) {
        try { if (item.path && fs.existsSync(item.path)) fs.unlinkSync(item.path); } catch {}
      }
      throw err;
    }
  }

  async resolve(url, uniqueId, tempDir) {
    const errors = [];
    const safeUrl = validateSocialUrl(url);
    console.log(`[IG-DL] [${uniqueId}] A iniciar resolução...`);

    const targetUrl = await resolveRedirects(safeUrl, { timeoutMs: 5000, maxRedirects: 5 });

    // TIER 1: fg-senna HTTP provider
    try {
      console.log(`[IG-DL] [Tier 1] HTTP provider (igdl)...`);
      let itemsList = [];
      for (let attempt = 1; attempt <= 2; attempt++) {
        const igData = await fetchCleanJson(`https://backend1.tioo.eu.org/igdl?url=${encodeURIComponent(targetUrl)}`, {
          timeoutMs: 15000
        });
        if (Array.isArray(igData)) itemsList = igData;
        else if (igData && Array.isArray(igData.data)) itemsList = igData.data;
        else if (igData && Array.isArray(igData.result)) itemsList = igData.result;
        else if (igData && (igData.url || igData.dl_url)) itemsList = [igData];
        else if (igData && igData.data && (igData.data.url || igData.data.dl_url)) itemsList = [igData.data];
        if (itemsList.length > 0) break;
        if (attempt < 2) await new Promise((r) => setTimeout(r, 1200));
      }

      if (itemsList.length > 0) {
        const downloaded = await this._downloadAndProcessItems(itemsList, uniqueId, tempDir);
        if (downloaded.length > 0) {
          console.log(`[IG-DL] Sucesso via Tier 1 (fg-senna)! ${downloaded.length} ficheiro(s).`);
          return {
            source: 'fg-senna',
            isCarousel: downloaded.length > 1,
            items: downloaded,
            title: 'Instagram'
          };
        }
      }
      throw new Error('Nenhum item válido retornado pelo Tier 1.');
    } catch (err) {
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.warn(`[IG-DL] Tier 1 falhou (${msg}). A avançar para Tier 2...`);
      errors.push(`Tier1: ${msg}`);
    }

    // TIER 2: instagram-url-direct
    try {
      console.log(`[IG-DL] [Tier 2] Módulo direto instagram-url-direct...`);
      const igDirectMod = require('instagram-url-direct');
      const igFn = igDirectMod.instagramGetUrl || igDirectMod.default || igDirectMod;
      if (typeof igFn === 'function') {
        const res = await Promise.race([
          igFn(targetUrl),
          new Promise((_, reject) => setTimeout(() => reject(new Error('SOCIAL_DOWNLOAD_TIMEOUT: Timeout 8s')), 8000))
        ]);
        const mediaUrls = Array.isArray(res?.url_list) ? res.url_list.filter(Boolean) : [];
        if (mediaUrls.length > 0) {
          const downloaded = await this._downloadAndProcessItems(mediaUrls.map((u) => ({ url: u })), uniqueId, tempDir);
          if (downloaded.length > 0) {
            console.log(`[IG-DL] Sucesso via Tier 2 (http-direct)! ${downloaded.length} ficheiro(s).`);
            return {
              source: 'http-direct',
              isCarousel: downloaded.length > 1,
              items: downloaded,
              title: 'Instagram'
            };
          }
        }
      }
      throw new Error('Nenhum URL extraído pelo Tier 2.');
    } catch (err) {
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.warn(`[IG-DL] Tier 2 falhou (${msg}). A avançar para Tier 3...`);
      errors.push(`Tier2: ${msg}`);
    }

    // TIER 3: yt-dlp (tenta sem cookies -> com cookies se existir)
    const cleanupTier3 = () => {
      try {
        for (const f of fs.readdirSync(tempDir)) {
          if (f.startsWith(`${uniqueId}_ig3_`)) {
            try { fs.unlinkSync(path.join(tempDir, f)); } catch {}
          }
        }
      } catch {}
    };

    try {
      console.log(`[IG-DL] [Tier 3] yt-dlp fallback...`);
      const outputTemplate = path.join(tempDir, `${uniqueId}_ig3_%(autonumber)s.%(ext)s`);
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
        files = fs.readdirSync(tempDir).filter((f) => f.startsWith(`${uniqueId}_ig3_`));
      } catch (e) {
        lastYtErr = e;
      }

      if (files.length === 0 && fs.existsSync(this.config.cookiesPath)) {
        const tempCookies = createTempCookiesCopy(this.config.cookiesPath, tempDir, uniqueId);
        try {
          await this.spawnProcess(this.config.ytdlpPath, [...baseArgs, '--cookies', tempCookies, targetUrl], { timeoutMs: 22000 });
          files = fs.readdirSync(tempDir).filter((f) => f.startsWith(`${uniqueId}_ig3_`));
        } catch (e) {
          lastYtErr = e;
        } finally {
          if (tempCookies) { try { fs.unlinkSync(tempCookies); } catch {} }
        }
      }

      if (files.length === 0) {
        throw lastYtErr || new Error('Nenhum ficheiro retornado pelo yt-dlp.');
      }

      const downloadedItems = [];
      for (const f of files) {
        let fullPath = path.join(tempDir, f);
        fullPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, fullPath, '[IG-DL]');
        downloadedItems.push({
          path: fullPath,
          mimetype: 'video/mp4',
          isVideo: true
        });
      }

      console.log(`[IG-DL] Sucesso via Tier 3 (yt-dlp)! ${downloadedItems.length} ficheiro(s).`);
      return {
        source: 'ytdlp-ig',
        isCarousel: downloadedItems.length > 1,
        items: downloadedItems,
        title: 'Instagram'
      };
    } catch (err) {
      cleanupTier3();
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.error(`[IG-DL] Tier 3 falhou: ${msg}`);
      errors.push(`Tier3: ${msg}`);
    }

    throw classifySocialErrors(errors, 'Instagram');
  }
}

module.exports = InstagramResolvers;
