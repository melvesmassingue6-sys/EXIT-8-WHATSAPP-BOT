/**
 * EXIT 8 — TikTok Resolvers
 * Tier 1: tikmate.app API (sem marca de água, rápido e estável no VPS)
 * Tier 2: tikwm.com API (suporte adicional a slides de fotos, fallback)
 * Tier 3: Cobalt API (apenas se COBALT_API_URL configurada)
 * Tier 4: yt-dlp fallback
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
  classifySocialErrors
} = require('./socialUtils');

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

class TikTokResolvers {
  constructor(config, spawnProcessFn) {
    this.config = config;
    this.spawnProcess = spawnProcessFn;
  }

  async resolve(url, uniqueId, tempDir) {
    const errors = [];
    const safeUrl = validateSocialUrl(url);
    console.log(`[TIKTOK-DL] [${uniqueId}] A iniciar resolução...`);

    const targetUrl = await resolveRedirects(safeUrl, { timeoutMs: 5000, maxRedirects: 5 });

    // TIER 1: tikmate.app API
    try {
      console.log(`[TIKTOK-DL] [Tier 1] tikmate.app API...`);
      const res = await fetchCleanJson('https://api.tikmate.app/api/lookup', {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': DEFAULT_UA
        },
        body: `url=${encodeURIComponent(targetUrl)}`,
        timeoutMs: 12000
      });

      if (res && res.success && res.token && res.id) {
        const title = res.desc || 'TikTok';
        const author = res.author_name || res.author_id || 'TikTok Creator';
        const downloadCandidates = [
          `https://tikmate.app/download/${res.token}/${res.id}.mp4?hd=1`,
          `https://tikmate.app/download/${res.token}/${res.id}.mp4`
        ];

        let lastDlErr = null;
        for (const dlUrl of downloadCandidates) {
          const rawPath = path.join(tempDir, `${uniqueId}_tk_tm.bin`);
          try {
            const detected = await downloadSocialFile(dlUrl, rawPath, {
              timeoutMs: 45000,
              maxBytes: (this.config.limits?.maxMp4SizeMb || 35) * 1024 * 1024,
              headers: { 'User-Agent': DEFAULT_UA, 'Referer': 'https://tikmate.app/' }
            });
            let outPath = path.join(tempDir, `${uniqueId}_tk_tm.${detected.ext}`);
            fs.renameSync(rawPath, outPath);
            if (detected.isVideo) {
              outPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, outPath, '[TIKTOK-DL]');
            }
            console.log(`[TIKTOK-DL] Sucesso via Tier 1 (tikmate)!`);
            return {
              source: 'http-tikmate',
              isCarousel: false,
              items: [{
                path: outPath,
                mimetype: detected.isVideo ? 'video/mp4' : detected.mimetype,
                isVideo: detected.isVideo
              }],
              title,
              author
            };
          } catch (dlErr) {
            try { if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath); } catch {}
            lastDlErr = dlErr;
          }
        }
        throw lastDlErr || new Error('Falha ao descarregar vídeo do tikmate.');
      }

      throw new Error(res?.message || 'Resposta vazia ou indisponível da API tikmate.');
    } catch (err) {
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.warn(`[TIKTOK-DL] Tier 1 falhou: ${msg}`);
      errors.push(`Tier1: ${msg}`);
    }

    // TIER 2: tikwm.com API (suporte a slides de fotos / fallback)
    try {
      console.log(`[TIKTOK-DL] [Tier 2] tikwm.com API...`);
      const res = await fetchCleanJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(targetUrl)}`, {
        timeoutMs: 8000
      });

      if (res && res.code === 0 && res.data) {
        const data = res.data;
        const title = data.title || 'TikTok';
        const author = data.author?.nickname || 'TikTok Creator';

        if (Array.isArray(data.images) && data.images.length > 0) {
          console.log(`[TIKTOK-DL] Slideshow detetado (${data.images.length} fotos).`);
          const items = [];
          try {
            for (let i = 0; i < Math.min(data.images.length, 10); i++) {
              const rawPath = path.join(tempDir, `${uniqueId}_tk_${i}.bin`);
              const detected = await downloadSocialFile(data.images[i], rawPath, {
                timeoutMs: 25000,
                maxBytes: 15 * 1024 * 1024,
                minBytes: 1000
              });
              const finalPath = path.join(tempDir, `${uniqueId}_tk_${i}.${detected.ext}`);
              fs.renameSync(rawPath, finalPath);
              items.push({
                path: finalPath,
                mimetype: detected.mimetype,
                isVideo: false
              });
            }
            if (items.length > 0) {
              return {
                source: 'http-tikwm',
                isCarousel: items.length > 1,
                items,
                title,
                author
              };
            }
          } catch (slideErr) {
            for (const it of items) {
              try { if (it.path && fs.existsSync(it.path)) fs.unlinkSync(it.path); } catch {}
            }
            throw slideErr;
          }
        }

        const videoUrl = data.play || data.hdplay || data.wmplay;
        if (videoUrl) {
          const rawPath = path.join(tempDir, `${uniqueId}_tk.bin`);
          const detected = await downloadSocialFile(videoUrl, rawPath, {
            timeoutMs: 45000,
            maxBytes: (this.config.limits?.maxMp4SizeMb || 35) * 1024 * 1024
          });
          let outPath = path.join(tempDir, `${uniqueId}_tk.${detected.ext}`);
          fs.renameSync(rawPath, outPath);
          if (detected.isVideo) {
            outPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, outPath, '[TIKTOK-DL]');
          }
          console.log(`[TIKTOK-DL] Sucesso via Tier 2 (tikwm)!`);
          return {
            source: 'http-tikwm',
            isCarousel: false,
            items: [{
              path: outPath,
              mimetype: detected.isVideo ? 'video/mp4' : detected.mimetype,
              isVideo: detected.isVideo
            }],
            title,
            author,
            duration: data.duration ? `${Math.floor(data.duration / 60)}:${String(data.duration % 60).padStart(2, '0')}` : 'N/A'
          };
        }
      }
      throw new Error(res?.msg || 'Resposta vazia ou indisponível da API tikwm.');
    } catch (err) {
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.warn(`[TIKTOK-DL] Tier 2 falhou: ${msg}`);
      errors.push(`Tier2: ${msg}`);
    }

    // TIER 3: Cobalt API (apenas se instância privada configurada)
    const cobaltBase = process.env.COBALT_API_URL ? process.env.COBALT_API_URL.replace(/\/+$/, '') : '';
    if (cobaltBase) {
      try {
        console.log(`[TIKTOK-DL] [Tier 3] Cobalt API configurada...`);
        const cobaltRes = await fetchCleanJson(`${cobaltBase}/`, {
          method: 'POST',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
          body: { url: targetUrl, downloadMode: 'auto' },
          timeoutMs: 10000
        });

        if (cobaltRes && cobaltRes.url) {
          const rawPath = path.join(tempDir, `${uniqueId}_tk_c.bin`);
          const detected = await downloadSocialFile(cobaltRes.url, rawPath, {
            timeoutMs: 45000,
            maxBytes: (this.config.limits?.maxMp4SizeMb || 35) * 1024 * 1024
          });
          let outPath = path.join(tempDir, `${uniqueId}_tk_c.${detected.ext}`);
          fs.renameSync(rawPath, outPath);
          if (detected.isVideo) {
            outPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, outPath, '[TIKTOK-DL]');
          }
          console.log(`[TIKTOK-DL] Sucesso via Tier 3 (Cobalt)!`);
          return {
            source: 'http-cobalt',
            isCarousel: false,
            items: [{
              path: outPath,
              mimetype: detected.isVideo ? 'video/mp4' : detected.mimetype,
              isVideo: detected.isVideo
            }],
            title: 'TikTok'
          };
        }
        throw new Error('Cobalt não retornou URL válido.');
      } catch (err) {
        const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
        console.warn(`[TIKTOK-DL] Tier 3 falhou: ${msg}`);
        errors.push(`Tier3: ${msg}`);
      }
    }

    // TIER 4: Local yt-dlp
    const outPath = path.join(tempDir, `${uniqueId}_tk_local.mp4`);
    try {
      console.log(`[TIKTOK-DL] [Tier 4] yt-dlp local...`);
      const args = [
        '--no-warnings',
        '--geo-bypass',
        '--force-ipv4',
        '--no-check-certificates',
        '--socket-timeout', '12',
        '--user-agent', MOBILE_UA,
        '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b',
        '--merge-output-format', 'mp4',
        '-o', outPath,
        targetUrl
      ];

      await this.spawnProcess(this.config.ytdlpPath, args, { timeoutMs: 25000 });
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 4096) {
        const finalPath = await ensureWhatsAppVideo(this.config, this.spawnProcess, outPath, '[TIKTOK-DL]');
        console.log(`[TIKTOK-DL] Sucesso via Tier 4 (yt-dlp)!`);
        return {
          source: 'local-ytdlp',
          isCarousel: false,
          items: [{
            path: finalPath,
            mimetype: 'video/mp4',
            isVideo: true
          }],
          title: 'TikTok'
        };
      }
      throw new Error('yt-dlp não gerou o ficheiro esperado.');
    } catch (err) {
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
      const msg = sanitizeLogText(err?.message || String(err || 'erro desconhecido'));
      console.error(`[TIKTOK-DL] Tier 4 falhou: ${msg}`);
      errors.push(`Tier4: ${msg}`);
    }

    throw classifySocialErrors(errors, 'TikTok');
  }
}

module.exports = TikTokResolvers;