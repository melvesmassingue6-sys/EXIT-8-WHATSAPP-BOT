/**
 * EXIT 8 — Download Engine Extractor (Multi-Provider Facade)
 * Extração de metadados e download de streams com cascata de fornecedores (HTTP Tier 1 -> Tier 2 -> Local yt-dlp)
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const config = require('./config');

const YouTubeResolvers = require('./providers/youtubeResolvers');
const InstagramResolvers = require('./providers/instagramResolvers');
const TikTokResolvers = require('./providers/tiktokResolvers');
const FacebookResolvers = require('./providers/facebookResolvers');

const PLATFORM_PATTERNS = [
  { platform: 'youtube', pattern: /(youtube\.com|youtu\.be)/i },
  { platform: 'instagram', pattern: /(instagram\.com|instagr\.am)/i },
  { platform: 'tiktok', pattern: /(tiktok\.com)/i },
  { platform: 'facebook', pattern: /(facebook\.com|fb\.watch|fb\.com)/i },
  { platform: 'twitter', pattern: /(twitter\.com|x\.com)/i },
  { platform: 'soundcloud', pattern: /(soundcloud\.com)/i },
  { platform: 'pinterest', pattern: /(pinterest\.com|pin\.it)/i }
];

function detectPlatform(url) {
  if (!url || typeof url !== 'string') return 'video';
  for (const p of PLATFORM_PATTERNS) {
    if (p.pattern.test(url)) return p.platform;
  }
  return 'video';
}

class Extractor {
  constructor() {
    this.tempDir = config.tempDir;
    this._spawnProcessBound = this._spawnProcess.bind(this);

    // Inicialização dos provedores especializados
    this.youtubeResolvers = new YouTubeResolvers(config, this._spawnProcessBound);
    this.instagramResolvers = new InstagramResolvers(config, this._spawnProcessBound);
    this.tiktokResolvers = new TikTokResolvers(config, this._spawnProcessBound);
    this.facebookResolvers = new FacebookResolvers(config, this._spawnProcessBound);
  }

  /**
   * Executa processo filho com timeout e argumentos seguros em array
   */
  async _spawnProcess(binary, args, options = {}) {
    const timeoutMs = options.timeoutMs || config.timeouts.download;

    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const child = spawn(binary, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });

      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill('SIGKILL'); } catch {}
        reject(new Error(`Timeout de execução excedido (${Math.round(timeoutMs / 1000)}s).`));
      }, timeoutMs);

      child.stdout.on('data', d => { stdout += d.toString(); });
      child.stderr.on('data', d => { stderr += d.toString(); });

      child.on('error', err => {
        clearTimeout(timer);
        if (!timedOut) reject(new Error(`Falha ao iniciar processo ${binary}: ${err.message}`));
      });

      child.on('close', code => {
        clearTimeout(timer);
        if (timedOut) return;

        if (code === 0) {
          resolve({ stdout, stderr, code });
        } else {
          const errMsg = stderr || stdout || `Processo terminou com código de erro ${code}`;
          reject(new Error(errMsg));
        }
      });
    });
  }

  /**
   * Extrai metadados completos de um URL sem baixar o arquivo
   */
  async extractMetadata(url) {
    const platform = detectPlatform(url);
    if (platform === 'youtube') {
      const fastMeta = await this.youtubeResolvers.resolveMetadataFast(url);
      if (fastMeta && fastMeta.title) return fastMeta;
    }
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--geo-bypass',
      '--force-ipv4',
      '--no-check-certificates',
      '--socket-timeout', '15',
      '--dump-single-json'
    ];

    let tempCookies = null;
    if (fs.existsSync(config.cookiesPath)) {
      tempCookies = path.join(this.tempDir, `meta_${Date.now()}_cookies.txt`);
      fs.copyFileSync(config.cookiesPath, tempCookies);
      try { fs.chmodSync(tempCookies, 0o600); } catch {}
      args.push('--cookies', tempCookies);
    }
    args.push(url);

    try {
      const res = await this._spawnProcess(config.ytdlpPath, args, { timeoutMs: config.timeouts.metadata });
      if (!res.stdout.trim()) {
        throw new Error('Metadados vazios.');
      }

      const meta = JSON.parse(res.stdout.trim());
      const durSec = Number(meta.duration) || 0;

      return {
        id: meta.id || String(Date.now()),
        title: String(meta.title || meta.description || 'Mídia').split('\n')[0].trim().substring(0, 100),
        author: String(meta.uploader || meta.channel || meta.creator || 'Oficial').trim(),
        durationSeconds: durSec,
        duration: durSec > 0 ? `${Math.floor(durSec / 60)}:${String(Math.floor(durSec % 60)).padStart(2, '0')}` : 'N/A',
        views: meta.view_count ? Number(meta.view_count).toLocaleString('pt-PT') : 'N/A',
        thumbnail: meta.thumbnail || (Array.isArray(meta.thumbnails) && meta.thumbnails.length > 0 ? meta.thumbnails[meta.thumbnails.length - 1].url : null),
        platform
      };
    } catch (err) {
      console.warn(`[EXTRACTOR] Metadados directos indisponíveis para ${url}:`, err.message);
      return {
        id: String(Date.now()),
        title: 'Vídeo Web',
        author: 'Oficial',
        durationSeconds: 0,
        duration: 'N/A',
        views: 'N/A',
        thumbnail: null,
        platform
      };
    } finally {
      if (tempCookies) { try { fs.unlinkSync(tempCookies); } catch {} }
    }
  }

  /**
   * Baixa stream de áudio com suporte a cascata de provedores (HTTP 1 -> HTTP 2 -> yt-dlp)
   */
  async extractAudioStream(urlOrQuery, uniqueId) {
    let target = String(urlOrQuery || '').trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(target)) {
      target = `https://www.youtube.com/watch?v=${target}`;
    }

    const platform = detectPlatform(target);
    if (platform === 'youtube' || target.startsWith('http')) {
      const result = await this.youtubeResolvers.resolveAudio(target, uniqueId, this.tempDir);
      return result.path;
    }

    // Se for query de texto, resolve via busca
    const result = await this.youtubeResolvers.resolveAudio(`ytsearch1:${target}`, uniqueId, this.tempDir);
    return result.path;
  }

  /**
   * Baixa stream de vídeo com suporte a cascata de provedores
   */
  async extractVideoStream(urlOrQuery, uniqueId) {
    let target = String(urlOrQuery || '').trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(target)) {
      target = `https://www.youtube.com/watch?v=${target}`;
    }

    const platform = detectPlatform(target);
    if (platform === 'youtube' || !target.startsWith('http')) {
      const result = await this.youtubeResolvers.resolveVideo(target, uniqueId, this.tempDir);
      return result.path;
    }

    // Para redes sociais, usa o resolver específico
    if (platform === 'instagram') {
      const igRes = await this.instagramResolvers.resolve(target, uniqueId, this.tempDir);
      if (igRes.items && igRes.items.length > 0) return igRes.items[0].path;
    } else if (platform === 'tiktok') {
      const tkRes = await this.tiktokResolvers.resolve(target, uniqueId, this.tempDir);
      if (tkRes.items && tkRes.items.length > 0) return tkRes.items[0].path;
    } else if (platform === 'facebook') {
      const fbRes = await this.facebookResolvers.resolve(target, uniqueId, this.tempDir);
      if (fbRes.items && fbRes.items.length > 0) return fbRes.items[0].path;
    }

    // Fallback universal yt-dlp
    const outputTemplate = path.join(this.tempDir, `${uniqueId}_raw.%(ext)s`);
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--geo-bypass',
      '--force-ipv4',
      '--no-check-certificates',
      '--socket-timeout', '20',
      '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b',
      '-o', outputTemplate,
      target
    ];

    if (fs.existsSync(config.cookiesPath)) {
      args.push('--cookies', config.cookiesPath);
    }

    await this._spawnProcess(config.ytdlpPath, args, { timeoutMs: config.timeouts.download });
    const files = fs.readdirSync(this.tempDir).filter(f => f.startsWith(`${uniqueId}_raw`));
    if (files.length === 0) {
      throw new Error('Falha ao obter ficheiro de vídeo da plataforma.');
    }
    return path.join(this.tempDir, files[0]);
  }

  /**
   * Baixa conteúdo social completo (suporta vídeos individuais e carrosséis de fotos/vídeos)
   */
  async extractSocialContent(url, platform, uniqueId) {
    if (platform === 'instagram') {
      return await this.instagramResolvers.resolve(url, uniqueId, this.tempDir);
    }
    if (platform === 'tiktok') {
      return await this.tiktokResolvers.resolve(url, uniqueId, this.tempDir);
    }
    if (platform === 'facebook') {
      return await this.facebookResolvers.resolve(url, uniqueId, this.tempDir);
    }

    // Fallback genérico para outras redes (Twitter, etc.)
    const videoPath = await this.extractVideoStream(url, uniqueId);
    return {
      source: 'local-ytdlp',
      isCarousel: false,
      items: [{
        path: videoPath,
        mimetype: 'video/mp4',
        isVideo: true
      }],
      title: 'Vídeo Social'
    };
  }
}

const extractor = new Extractor();

module.exports = {
  Extractor,
  extractor,
  detectPlatform
};
