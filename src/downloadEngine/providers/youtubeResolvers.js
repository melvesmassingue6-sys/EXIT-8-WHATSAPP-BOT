/**
 * EXIT 8 — YouTube Resolvers (Estratégia adaptada do Senna Bot / fg-senna + yt-dlp)
 * Tier 1: Senna HTTP API (backend1.tioo.eu.org via axios limpo, com validação de Video ID e retry para cache frio)
 * Tier 2: Cobalt API HTTP (apenas se COBALT_API_URL configurada no ambiente)
 * Tier 3: yt-dlp local com --force-ipv4 e cookies seguros (se válidos)
 */

const path = require('path');
const fs = require('fs');
const axios = require('axios');
const { fetchJson, downloadFileFromUrl } = require('./httpUtils');

const SENNA_YT_ENDPOINT = 'https://backend1.tioo.eu.org/youtube';

function extractYouTubeVideoId(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\.|^m\.|^music\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = u.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
        const candidate = parts[1];
        if (/^[a-zA-Z0-9_-]{11}$/.test(candidate)) return candidate;
      }
    }
  } catch {}
  return null;
}

function normalizeYouTubeUrl(rawUrl) {
  const videoId = extractYouTubeVideoId(rawUrl);
  return videoId ? `https://www.youtube.com/watch?v=${videoId}` : String(rawUrl || '').trim();
}

function verifyStreamMatchesVideoId(streamUrl, expectedVideoId) {
  if (!expectedVideoId || !streamUrl) return true;
  try {
    const u = new URL(streamUrl);
    const token = u.searchParams.get('token');
    if (!token || !token.includes('.')) return true;
    const payloadB64 = token.split('.')[0];
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (decoded && decoded.v && decoded.v !== expectedVideoId) {
      return false;
    }
  } catch {}
  return true;
}

function classifyYtdlpError(rawErrMsg) {
  const msg = String(rawErrMsg || '');
  if (/cookies are no longer valid/i.test(msg)) {
    return new Error('AUTH_COOKIES_INVALID: Os cookies do YouTube configurados na VPS expiraram ou foram rodados pelo navegador. Atualize com !cookies salvar.');
  }
  if (/Sign in to confirm you.?re not a bot|LOGIN_REQUIRED/i.test(msg)) {
    return new Error('AUTH_BOT_CHECK: O YouTube exigiu autenticação/verificação anti-bot no IP do servidor.');
  }
  if (/Private video|members-only|Join this channel/i.test(msg)) {
    return new Error('AUTH_RESTRICTED: Este vídeo é privado ou exclusivo para membros.');
  }
  if (/Video unavailable|This video is unavailable|has been removed|copyright/i.test(msg)) {
    return new Error('MEDIA_UNAVAILABLE: Este vídeo não está disponível ou foi removido pelo YouTube.');
  }
  if (/confirm your age|age.?restricted/i.test(msg)) {
    return new Error('AUTH_AGE_RESTRICTED: Este vídeo possui restrição de idade e requer cookies autenticados válidos.');
  }
  return new Error(msg.slice(-300) || 'Falha na extração via yt-dlp.');
}

function createTempCookiesCopy(cookiesPath, tempDir, uniqueId) {
  if (!cookiesPath || !fs.existsSync(cookiesPath)) return null;
  const copyPath = path.join(tempDir, `${uniqueId}_yt_cookies.txt`);
  fs.copyFileSync(cookiesPath, copyPath);
  try { fs.chmodSync(copyPath, 0o600); } catch {}
  return copyPath;
}

class YouTubeResolvers {
  constructor(config, spawnProcessFn) {
    this.config = config;
    this.spawnProcess = spawnProcessFn;
  }

  /**
   * Consulta a API do Senna (backend1.tioo.eu.org) com axios limpo (sem User-Agent de browser)
   * e retentativa para contornar respostas frias {"status":true} sem links ou 502/503 transitórios.
   */
  async _querySennaEndpoint(targetUrl) {
    const canonicalUrl = normalizeYouTubeUrl(targetUrl);
    const expectedVideoId = extractYouTubeVideoId(canonicalUrl);
    const requestUrl = `${SENNA_YT_ENDPOINT}?url=${encodeURIComponent(canonicalUrl)}`;
    const timeoutMs = this.config.timeouts.tiooApi || 28000;
    const maxAttempts = 3;
    let lastError = 'Resposta vazia do provedor Senna.';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await axios.get(requestUrl, {
          timeout: timeoutMs,
          validateStatus: (s) => s >= 200 && s < 600,
        });

        const data = res.data;
        if (res.status === 200 && data && data.status && (data.mp3 || data.mp4)) {
          const mediaUrl = data.mp3 || data.mp4;
          if (!verifyStreamMatchesVideoId(mediaUrl, expectedVideoId)) {
            throw new Error(`Inconsistência de mídia: URL retornado pertence a outro vídeo (esperado ${expectedVideoId}).`);
          }
          return data;
        }

        if (res.status >= 500 || (data && data.status === true && !data.mp3 && !data.mp4)) {
          lastError = res.status >= 500
            ? `HTTP ${res.status} temporário no provedor Senna`
            : 'Provedor Senna em aquecimento de cache (sem links na tentativa)';
        } else if (data && data.status === false) {
          throw new Error(data.message || 'O provedor Senna não conseguiu resolver este vídeo.');
        } else {
          lastError = `Resposta inesperada HTTP ${res.status}`;
        }
      } catch (err) {
        lastError = err.message || 'Erro de ligação ao provedor Senna';
        if (lastError.includes('Inconsistência de mídia')) {
          throw err;
        }
      }

      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }

    throw new Error(lastError);
  }

  /**
   * Extração ultrarrápida (<0.5s) de título/autor do YouTube sem lançar yt-dlp.
   */
  async resolveMetadataFast(targetUrl) {
    const canonicalUrl = normalizeYouTubeUrl(targetUrl);
    const videoId = extractYouTubeVideoId(canonicalUrl);
    if (!videoId) return null;

    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
      const res = await axios.get(oembedUrl, { timeout: 6000 });
      if (res.data && res.data.title) {
        return {
          id: videoId,
          title: String(res.data.title).trim().substring(0, 120),
          author: String(res.data.author_name || 'Oficial').trim(),
          durationSeconds: 0,
          duration: 'N/A',
          views: 'N/A',
          thumbnail: res.data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          platform: 'youtube',
        };
      }
    } catch {}

    return null;
  }

  async resolveAudio(targetUrl, uniqueId, tempDir) {
    const canonicalUrl = normalizeYouTubeUrl(targetUrl);
    const expectedVideoId = extractYouTubeVideoId(canonicalUrl);
    const errors = [];

    // TIER 1: Método Senna (backend1.tioo.eu.org)
    try {
      console.log(`[YOUTUBE RESOLVER] [Audio] Tier 1 (Senna): ${canonicalUrl}`);
      const tiooData = await this._querySennaEndpoint(canonicalUrl);
      const streamUrl = tiooData.mp3 || tiooData.dl_url;
      if (streamUrl) {
        if (!verifyStreamMatchesVideoId(streamUrl, expectedVideoId)) {
          throw new Error('URL de áudio retornado não corresponde ao vídeo selecionado.');
        }
        const outPath = path.join(tempDir, `${uniqueId}_raw.mp3`);
        await downloadFileFromUrl(streamUrl, outPath, {
          timeoutMs: 75000,
          maxBytes: this.config.limits.maxMp3SizeMb * 1024 * 1024,
          cleanHeaders: true,
        });

        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
          console.log('[YOUTUBE RESOLVER] [Audio] Sucesso via Tier 1 (Senna)!');
          return {
            path: outPath,
            source: 'http-senna',
            title: tiooData.title || null,
            author: tiooData.author || null,
          };
        }
      }
      throw new Error('Link MP3 ausente ou ficheiro vazio do provedor Senna.');
    } catch (err) {
      console.warn(`[YOUTUBE RESOLVER] [Audio] Tier 1 falhou: ${err.message}`);
      errors.push(`Senna: ${err.message}`);
    }

    // TIER 2: Cobalt API (apenas se configurado explicitamente no ambiente)
    const cobaltBase = process.env.COBALT_API_URL;
    if (cobaltBase) {
      try {
        console.log(`[YOUTUBE RESOLVER] [Audio] Tier 2 (Cobalt): ${cobaltBase}`);
        const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
        if (process.env.COBALT_API_KEY) {
          headers.Authorization = `Api-Key ${process.env.COBALT_API_KEY}`;
        }
        const cobaltRes = await fetchJson(`${cobaltBase.replace(/\/$/, '')}/`, {
          method: 'POST',
          headers,
          body: { url: canonicalUrl, downloadMode: 'audio', audioFormat: 'mp3' },
          timeoutMs: 12000,
        });
        if (cobaltRes && cobaltRes.url) {
          const outPath = path.join(tempDir, `${uniqueId}_raw.mp3`);
          await downloadFileFromUrl(cobaltRes.url, outPath, {
            timeoutMs: 75000,
            maxBytes: this.config.limits.maxMp3SizeMb * 1024 * 1024,
            cleanHeaders: true,
          });
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
            return { path: outPath, source: 'http-cobalt', title: null, author: null };
          }
        }
        throw new Error(cobaltRes?.error?.code || 'Resposta inválida do Cobalt.');
      } catch (err) {
        console.warn(`[YOUTUBE RESOLVER] [Audio] Tier 2 falhou: ${err.message}`);
        errors.push(`Cobalt: ${err.message}`);
      }
    }

    // TIER 3: yt-dlp local com --force-ipv4 e cópia isolada de cookies (impede yt-dlp de sobrescrever cookies.txt)
    console.log('[YOUTUBE RESOLVER] [Audio] Tier 3: yt-dlp local...');
    const outputTemplate = path.join(tempDir, `${uniqueId}_raw.%(ext)s`);
    const tempCookies = createTempCookiesCopy(this.config.cookiesPath, tempDir, uniqueId);
    const args = [
      '--no-playlist',
      '--geo-bypass',
      '--force-ipv4',
      '--no-check-certificates',
      '--socket-timeout', '15',
      '-f', 'ba[ext=m4a]/ba/b',
      '-o', outputTemplate,
    ];
    if (tempCookies) {
      args.push('--cookies', tempCookies);
    }
    args.push(canonicalUrl);

    try {
      await this.spawnProcess(this.config.ytdlpPath, args, { timeoutMs: this.config.timeouts.download });
      const files = fs.readdirSync(tempDir).filter((f) => f.startsWith(`${uniqueId}_raw`));
      if (files.length === 0) {
        throw new Error('yt-dlp não gerou o ficheiro de áudio.');
      }
      console.log('[YOUTUBE RESOLVER] [Audio] Sucesso via Tier 3 (yt-dlp local)!');
      return {
        path: path.join(tempDir, files[0]),
        source: 'local-ytdlp',
      };
    } catch (err) {
      const classified = classifyYtdlpError(err.message);
      console.error('[YOUTUBE RESOLVER] [Audio] Tier 3 (yt-dlp) falhou:', classified.message);
      errors.push(classified.message);
      throw new Error(errors.join(' | '));
    } finally {
      if (tempCookies) { try { fs.unlinkSync(tempCookies); } catch {} }
    }
  }

  async resolveVideo(targetUrl, uniqueId, tempDir) {
    const canonicalUrl = normalizeYouTubeUrl(targetUrl);
    const expectedVideoId = extractYouTubeVideoId(canonicalUrl);
    const errors = [];

    // TIER 1: Método Senna (backend1.tioo.eu.org)
    try {
      console.log(`[YOUTUBE RESOLVER] [Video] Tier 1 (Senna): ${canonicalUrl}`);
      const tiooData = await this._querySennaEndpoint(canonicalUrl);
      const streamUrl = tiooData.mp4 || tiooData.dl_url;
      if (streamUrl) {
        if (!verifyStreamMatchesVideoId(streamUrl, expectedVideoId)) {
          throw new Error('URL de vídeo retornado não corresponde ao item selecionado.');
        }
        const outPath = path.join(tempDir, `${uniqueId}_raw.mp4`);
        await downloadFileFromUrl(streamUrl, outPath, {
          timeoutMs: 95000,
          maxBytes: this.config.limits.maxMp4SizeMb * 1024 * 1024,
          cleanHeaders: true,
        });

        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
          console.log('[YOUTUBE RESOLVER] [Video] Sucesso via Tier 1 (Senna)!');
          return {
            path: outPath,
            source: 'http-senna',
            title: tiooData.title || null,
            author: tiooData.author || null,
          };
        }
      }
      throw new Error('Link MP4 ausente ou ficheiro vazio do provedor Senna.');
    } catch (err) {
      console.warn(`[YOUTUBE RESOLVER] [Video] Tier 1 falhou: ${err.message}`);
      errors.push(`Senna: ${err.message}`);
    }

    // TIER 2: Cobalt API (apenas se configurado explicitamente no ambiente)
    const cobaltBase = process.env.COBALT_API_URL;
    if (cobaltBase) {
      try {
        console.log(`[YOUTUBE RESOLVER] [Video] Tier 2 (Cobalt): ${cobaltBase}`);
        const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
        if (process.env.COBALT_API_KEY) {
          headers.Authorization = `Api-Key ${process.env.COBALT_API_KEY}`;
        }
        const cobaltRes = await fetchJson(`${cobaltBase.replace(/\/$/, '')}/`, {
          method: 'POST',
          headers,
          body: { url: canonicalUrl, downloadMode: 'auto', videoQuality: '720' },
          timeoutMs: 12000,
        });
        if (cobaltRes && cobaltRes.url) {
          const outPath = path.join(tempDir, `${uniqueId}_raw.mp4`);
          await downloadFileFromUrl(cobaltRes.url, outPath, {
            timeoutMs: 95000,
            maxBytes: this.config.limits.maxMp4SizeMb * 1024 * 1024,
            cleanHeaders: true,
          });
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
            return { path: outPath, source: 'http-cobalt', title: null, author: null };
          }
        }
        throw new Error(cobaltRes?.error?.code || 'Resposta inválida do Cobalt.');
      } catch (err) {
        console.warn(`[YOUTUBE RESOLVER] [Video] Tier 2 falhou: ${err.message}`);
        errors.push(`Cobalt: ${err.message}`);
      }
    }

    // TIER 3: yt-dlp local com cópia isolada de cookies
    console.log('[YOUTUBE RESOLVER] [Video] Tier 3: yt-dlp local...');
    const outputTemplate = path.join(tempDir, `${uniqueId}_raw.%(ext)s`);
    const tempCookies = createTempCookiesCopy(this.config.cookiesPath, tempDir, uniqueId);
    const args = [
      '--no-playlist',
      '--geo-bypass',
      '--force-ipv4',
      '--no-check-certificates',
      '--socket-timeout', '15',
      '-f', 'bv*[height<=720][vcodec^=avc][ext=mp4]+ba[ext=m4a]/bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*[height<=720]+ba/b',
      '--merge-output-format', 'mp4',
      '-o', outputTemplate,
    ];
    if (tempCookies) {
      args.push('--cookies', tempCookies);
    }
    args.push(canonicalUrl);

    try {
      await this.spawnProcess(this.config.ytdlpPath, args, { timeoutMs: this.config.timeouts.download });
      const files = fs.readdirSync(tempDir).filter((f) => f.startsWith(`${uniqueId}_raw`));
      if (files.length === 0) {
        throw new Error('yt-dlp não gerou o ficheiro de vídeo.');
      }
      console.log('[YOUTUBE RESOLVER] [Video] Sucesso via Tier 3 (yt-dlp local)!');
      return {
        path: path.join(tempDir, files[0]),
        source: 'local-ytdlp',
      };
    } catch (err) {
      const classified = classifyYtdlpError(err.message);
      console.error('[YOUTUBE RESOLVER] [Video] Tier 3 (yt-dlp) falhou:', classified.message);
      errors.push(classified.message);
      throw new Error(errors.join(' | '));
    } finally {
      if (tempCookies) { try { fs.unlinkSync(tempCookies); } catch {} }
    }
  }
}

module.exports = YouTubeResolvers;
module.exports.extractYouTubeVideoId = extractYouTubeVideoId;
module.exports.normalizeYouTubeUrl = normalizeYouTubeUrl;
module.exports.verifyStreamMatchesVideoId = verifyStreamMatchesVideoId;
module.exports.classifyYtdlpError = classifyYtdlpError;
