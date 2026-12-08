const { detectUnionStickerCrop, buildStickerFilterChain } = require('./stickerFraming');
const MAX_ANIMATED_STICKER_DURATION_S = 9.0;
/**
 * EXIT 8 — Processador de Mídia e Downloader Universal (FFmpeg + yt-dlp)
 * 
 * Funcionalidades:
 * 1. Download de Músicas (!play / !musica):
 *    - Obtém metadados completos (Título, Artista/Canal, Duração, Visualizações, Capa/Thumbnail).
 *    - Baixa o áudio e converte para MP3 otimizado via FFmpeg.
 *    - Retorna a foto da capa + dados + arquivo de áudio.
 * 2. Download de Vídeos Sociais (!video, !insta, !tiktok, !fb, !yt):
 *    - Baixa vídeos do Instagram, TikTok, Facebook, YouTube, Twitter.
 *    - Comprime automaticamente para <16MB se ultrapassar o limite do WhatsApp.
 * 3. Operações com FFmpeg:
 *    - Conversão para Mensagem de Voz WhatsApp (PTT Opus OGG).
 *    - Conversão para MP3.
 *    - Corte de áudio e vídeo (trim).
 *    - Compressão inteligente de vídeo.
 *    - Criação de Stickers estáticos e animados (WebP 512x512).
 * 4. Proteção do VPS (954 MB RAM, 2 vCPUs):
 *    - child_process.spawn controlado sem injeção de shell.
 *    - Timeout rigoroso de no máximo 2 minutos (120.000 ms).
 *    - Limite de threads de CPU (-threads 2) e CRF econômico.
 *    - Limpeza de arquivos temporários em blocos finally.
 *    - Cache inteligente (MediaCache) para evitar retrabalho.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsyncMp = promisify(execFile);
const https = require('https');
const http = require('http');
const { mediaCache } = require('./mediaCache');

class MediaProcessor {
  constructor(options = {}) {
    this.ffmpegPath = options.ffmpegPath || process.env.FFMPEG_PATH || (fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : 'ffmpeg');
    this.ffprobePath = options.ffprobePath || process.env.FFPROBE_PATH || (fs.existsSync('/usr/bin/ffprobe') ? '/usr/bin/ffprobe' : 'ffprobe');
    this.ffmpegLocation = options.ffmpegLocation || (fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin' : (path.isAbsolute(this.ffmpegPath) ? path.dirname(this.ffmpegPath) : null));
    this.ytdlpPath = options.ytdlpPath || process.env.YTDLP_PATH || '/usr/local/bin/yt-dlp';
    if (!fs.existsSync(this.ytdlpPath)) {
      // Fallback para comando padrão se não estiver em /usr/local/bin/yt-dlp
      this.ytdlpPath = 'yt-dlp';
    }

    this.tempDir = path.join(__dirname, '..', 'assets', 'temp');
    this.timeoutMs = options.timeoutMs || 120000; // 2 minutos máximo

    this._ensureDirs();
    this._cleanupStaleFiles(0);
    this._startPeriodicCleanup();
  }

  _ensureDirs() {
    try {
      if (!fs.existsSync(this.tempDir)) {
        fs.mkdirSync(this.tempDir, { recursive: true });
      }
    } catch {}
  }

  /**
   * POLÍTICA OBRIGATÓRIA DE ARMAZENAMENTO — EXIT 8
   * Limpeza de arquivos temporários:
   * - No arranque (maxAgeMs = 0): elimina qualquer ficheiro temporário órfão de reinícios anteriores.
   * - Em execução periódica (maxAgeMs = 1 hora): elimina automaticamente ficheiros temporários
   *   com mais de 1 hora de antiguidade, garantindo que nada ocupe armazenamento permanente.
   * Não toca em ficheiros de autenticação, bases de dados SQLite, configs ou banners permanentes.
   */
  _cleanupStaleFiles(maxAgeMs = 0) {
    try {
      if (!fs.existsSync(this.tempDir)) return;
      const files = fs.readdirSync(this.tempDir);
      let count = 0;
      let freedBytes = 0;
      const now = Date.now();

      const mediaExts = new Set(['.mp3', '.mp4', '.mkv', '.m4a', '.webm', '.opus', '.ogg', '.jpg', '.jpeg', '.webp', '.json', '.part', '.ytdl', '.bin']);

      for (const file of files) {
        const filePath = path.join(this.tempDir, file);
        try {
          const stat = fs.statSync(filePath);
          if (stat.isDirectory()) {
            if (file === 'cache') {
              try { fs.rmSync(filePath, { recursive: true, force: true }); } catch {}
            }
            continue;
          }

          // Se for limpeza periódica, só elimina ficheiros com idade superior a maxAgeMs
          if (maxAgeMs > 0 && (now - stat.mtimeMs < maxAgeMs)) {
            continue;
          }

          const ext = path.extname(file).toLowerCase();
          const isTempMedia = mediaExts.has(ext) && (
            file.startsWith('song_') ||
            file.startsWith('vid_') ||
            file.startsWith('comp_') ||
            file.startsWith('cut_') ||
            file.startsWith('voice_') ||
            file.startsWith('audio_') ||
            file.startsWith('temp_') ||
            file.startsWith('sticker_') ||
            file.startsWith('stk_') ||
            file.startsWith('input_') ||
            file.startsWith('test_') ||
            file.startsWith('mp3_') ||
            file.endsWith('.info.json') ||
            file.endsWith('.part')
          );

          if (isTempMedia) {
            freedBytes += stat.size;
            fs.unlinkSync(filePath);
            count++;
          }
        } catch {}
      }

      if (count > 0) {
        const label = maxAgeMs === 0 ? 'Inicialização' : 'Limpeza Periódica';
        console.log(`[STORAGE_POLICY] ${label}: ${count} ficheiro(s) temporário(s) eliminado(s) (${(freedBytes / 1024 / 1024).toFixed(2)} MB libertados).`);
      } else if (maxAgeMs === 0) {
        console.log('[STORAGE_POLICY] Inicialização: Pasta temporária limpa (nenhum ficheiro órfão).');
      }
    } catch (err) {
      console.warn('[STORAGE_POLICY] Aviso na limpeza:', err.message);
    }
  }

  /**
   * Executa varredura periódica a cada 30 minutos eliminando ficheiros com mais de 1 hora
   */
  _startPeriodicCleanup(intervalMs = 30 * 60 * 1000, maxAgeMs = 60 * 60 * 1000) {
    if (this._periodicTimer) return;
    this._periodicTimer = setInterval(() => {
      this._cleanupStaleFiles(maxAgeMs);
    }, intervalMs);
    this._periodicTimer.unref?.();
  }

  /**
   * POLÍTICA OBRIGATÓRIA DE ARMAZENAMENTO — EXIT 8
   * Elimina imediatamente todos os ficheiros temporários gerados por uma operação individual.
   * Concorrência segura: apenas remove ficheiros associados ao uniqueId exclusivo do pedido.
   * Não afeta outros downloads ou requisições paralelas.
   */
  cleanupJobFiles(uniqueId, filePaths = []) {
    if (!uniqueId && (!filePaths || filePaths.length === 0)) return;

    const filesToDelete = new Set();

    // 1. Ficheiros passados explicitamente
    for (const fp of filePaths) {
      if (fp && typeof fp === 'string' && fs.existsSync(fp)) {
        filesToDelete.add(fp);
      }
    }

    // 2. Ficheiros temporários no diretório com o prefixo uniqueId
    if (uniqueId && typeof uniqueId === 'string' && uniqueId.length > 3) {
      try {
        const tempFiles = fs.readdirSync(this.tempDir);
        for (const f of tempFiles) {
          if (f.startsWith(uniqueId)) {
            filesToDelete.add(path.join(this.tempDir, f));
          }
        }
      } catch (err) {
        console.warn('[STORAGE_POLICY] Aviso ao listar ficheiros temporários:', err.message);
      }
    }

    let totalFreedBytes = 0;
    let deletedCount = 0;

    for (const filePath of filesToDelete) {
      try {
        // Proteção estrita: NUNCA eliminar fora de assets/temp, nem dados permanentes
        const normalized = path.resolve(filePath);
        const normalizedTemp = path.resolve(this.tempDir);
        if (!normalized.startsWith(normalizedTemp)) {
          console.warn(`[STORAGE_POLICY] Bloqueio de segurança: tentativa de eliminação fora de assets/temp recusada (${normalized})`);
          continue;
        }

        if (fs.existsSync(filePath)) {
          const stats = fs.statSync(filePath);
          totalFreedBytes += stats.size;
          fs.unlinkSync(filePath);
          deletedCount++;
          console.log(`[STORAGE_POLICY] Ficheiro temporário eliminado: ${path.basename(filePath)} (${(stats.size / 1024).toFixed(1)} KB)`);
        }
      } catch (err) {
        console.warn(`[STORAGE_POLICY] Falha ao eliminar ${path.basename(filePath)}:`, err.message);
      }
    }

    if (deletedCount > 0) {
      console.log(`[STORAGE_POLICY] Conclusão [${uniqueId}]: ${deletedCount} ficheiro(s) temporário(s) removido(s) (${(totalFreedBytes / 1024 / 1024).toFixed(2)} MB libertados). VPS 100% limpa.`);
    }
  }

  /**
   * Executa um processo filho de forma segura e controlada por stream e timeout
   */
  _spawnProcess(command, args, options = {}) {
    const timeout = options.timeoutMs || this.timeoutMs;
    return new Promise((resolve, reject) => {
      let isDone = false;
      let stdoutData = '';
      let stderrData = '';

      const proc = spawn(command, args, {
        cwd: options.cwd || this.tempDir,
        env: { ...process.env, ...options.env }
      });

      const timer = setTimeout(() => {
        if (!isDone) {
          isDone = true;
          try {
            proc.kill('SIGKILL');
          } catch {}
          reject(new Error(`TIMEOUT: Processo ${command} excedeu ${timeout / 1000}s.`));
        }
      }, timeout);
      timer.unref?.();

      if (proc.stdout) {
        proc.stdout.on('data', chunk => {
          stdoutData += chunk.toString();
          // Previne estouro de memória se o processo cuspir dados enormes
          if (stdoutData.length > 5 * 1024 * 1024) {
            stdoutData = stdoutData.substring(stdoutData.length - 2 * 1024 * 1024);
          }
        });
      }

      if (proc.stderr) {
        proc.stderr.on('data', chunk => {
          stderrData += chunk.toString();
          if (stderrData.length > 2 * 1024 * 1024) {
            stderrData = stderrData.substring(stderrData.length - 1 * 1024 * 1024);
          }
        });
      }

      proc.on('error', err => {
        if (!isDone) {
          isDone = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      proc.on('close', code => {
        if (!isDone) {
          isDone = true;
          clearTimeout(timer);
          if (code === 0) {
            resolve({ stdout: stdoutData, stderr: stderrData, code });
          } else {
            let cleanMsg = '';
            if (stderrData) {
              const lines = stderrData.split('\n')
                .map(l => l.trim())
                .filter(l => l.startsWith('ERROR:') || l.includes('Error:') || l.includes('error:'));
              if (lines.length > 0) {
                cleanMsg = lines[lines.length - 1].replace(/^ERROR:\s*(\[[^\]]+\])?\s*/i, '').trim();
              }
            }
            if (cleanMsg.includes('Sign in to confirm') || cleanMsg.includes('sign in to confirm') || cleanMsg.includes('bot') || cleanMsg.includes('cookies')) {
              cleanMsg = 'Este conteúdo requer verificação de segurança/autenticação da plataforma.';
            }
            if (cleanMsg.includes('DRM protected')) {
              cleanMsg = 'Esta faixa possui proteção de direitos de autor exclusiva (DRM).';
            }
            if (!cleanMsg || cleanMsg.length < 3 || cleanMsg.toLowerCase() === 't') {
              cleanMsg = `Não foi possível processar o pedido na plataforma (código ${code}).`;
            }
            const err = new Error(cleanMsg);
            err.code = code;
            err.stderr = stderrData;
            err.stdout = stdoutData;
            reject(err);
          }
        }
      });
    });
  }

  /**
   * Baixa uma imagem via URL (ex: capa/thumbnail de música)
   */
  downloadImageFile(url, destPath) {
    return new Promise((resolve, reject) => {
      if (!url || !url.startsWith('http')) {
        return reject(new Error('URL de miniatura inválido'));
      }

      const client = url.startsWith('https') ? https : http;
      const fileStream = fs.createWriteStream(destPath);

      const req = client.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          // Seguir redirecionamento
          fileStream.close();
          try { fs.unlinkSync(destPath); } catch {}
          return this.downloadImageFile(res.headers.location, destPath).then(resolve).catch(reject);
        }

        if (res.statusCode !== 200) {
          fileStream.close();
          try { fs.unlinkSync(destPath); } catch {}
          return reject(new Error(`Falha HTTP ${res.statusCode} ao baixar imagem`));
        }

        res.pipe(fileStream);

        fileStream.on('finish', () => {
          fileStream.close(() => resolve(destPath));
        });
      });

      req.on('error', err => {
        try { fs.unlinkSync(destPath); } catch {}
        reject(err);
      });

      req.setTimeout(20000, () => {
        req.destroy(new Error('Timeout ao baixar imagem'));
      });
    });
  }

  /**
   * Converte qualquer formato de imagem (WebP, PNG, etc.) para JPEG padrão de alta compatibilidade
   */
  async convertImageToJpg(inputPath, outputPath) {
    if (!fs.existsSync(inputPath)) return inputPath;
    try {
      await this._spawnProcess(this.ffmpegPath, [
        '-y',
        '-i', inputPath,
        '-q:v', '2',
        outputPath
      ], { timeoutMs: 15000 });
      if (fs.existsSync(outputPath)) {
        return outputPath;
      }
    } catch (err) {
      console.warn('[MEDIA] Falha na conversão de imagem para JPG:', err.message);
    }
    return inputPath;
  }

  /**
   * Sanitiza nomes de arquivos
   */
  _sanitizeFilename(name) {
    return (name || 'midia')
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_')
      .substring(0, 60);
  }

  /**
   * Formata visualizações em número legível (ex: 1.2M, 450K)
   */
  _formatViews(views) {
    const num = Number(views);
    if (isNaN(num) || num <= 0) return 'N/A';
    if (num >= 1_000_000_000) return (num / 1_000_000_000).toFixed(1) + 'B';
    if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + 'M';
    if (num >= 1_000) return (num / 1_000).toFixed(1) + 'K';
    return String(num);
  }

  /**
   * Formata duração em mm:ss ou hh:mm:ss
   */
  _formatDuration(seconds) {
    const sec = Math.floor(Number(seconds) || 0);
    if (sec <= 0) return '00:00';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  /**
   * Obtém metadados reais embutidos num arquivo de áudio via ffprobe
   */
  async getAudioMetadata(filePath) {
    if (!fs.existsSync(filePath)) return null;
    try {
      const res = await this._spawnProcess(this.ffprobePath, [
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        filePath
      ], { timeoutMs: 10000 });
      if (res && res.stdout) {
        const data = JSON.parse(res.stdout);
        const tags = data.format?.tags || {};
        return {
          title: tags.title || tags.TITLE || null,
          artist: tags.artist || tags.ARTIST || tags.album_artist || null,
          duration: data.format?.duration ? Number(data.format.duration) : null
        };
      }
    } catch (e) {
      console.warn('[MEDIA] Aviso ao ler tags com ffprobe:', e.message);
    }
    return null;
  }

  /**
   * Obtém metadados públicos de vídeos do YouTube via oEmbed oficial (sem cookies, sem bloqueio de IP)
   */
  async fetchYoutubeOembed(url) {
    if (!url || !/youtube\.com|youtu\.be/i.test(url)) return null;
    return new Promise((resolve) => {
      try {
        const clean = url.trim();
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(clean)}&format=json`;
        const req = https.get(oembedUrl, { timeout: 6000 }, (res) => {
          if (res.statusCode !== 200) return resolve(null);
          let data = '';
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => {
            try {
              const json = JSON.parse(data);
              resolve({
                title: json.title || null,
                author: json.author_name || null,
                thumbnailUrl: json.thumbnail_url || null
              });
            } catch {
              resolve(null);
            }
          });
        });
        req.on('error', () => resolve(null));
        req.on('timeout', () => {
          req.destroy();
          resolve(null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  /**
   * Extrai e limpa modificadores de pesquisa como 'lyrics', 'letra', etc.
   */
  parseSearchQuery(rawQuery) {
    let clean = String(rawQuery || '').trim();
    const hasLyricsIntent = /\b(lyrics?|letras?)\b/i.test(clean);

    let coreQuery = clean
      .replace(/\b(official\s+lyrics?|lyric\s+video|video\s+com\s+letra|letra\s+oficial)\b/gi, '')
      .replace(/\b(lyrics?|letras?)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!coreQuery) coreQuery = clean;

    return {
      originalQuery: clean,
      coreQuery,
      hasLyricsIntent
    };
  }

  /**
   * Ordena e pontua os resultados para priorizar versões originais, áudio oficial e vídeo oficial,
   * rebaixando versões como slowed, reverb, remix, nightcore, cover, salvo se explicitamente solicitadas.
   */
  _rankSearchResults(candidates, originalQuery, coreQuery) {
    if (!candidates || candidates.length === 0) return [];

    const orig = String(originalQuery || '').toLowerCase();
    const core = String(coreQuery || '').toLowerCase();

    const userWantsSlowed = /\b(slowed|slow|reverb)\b/i.test(orig);
    const userWantsSpedUp = /\b(sped\s*up|speed\s*up|acelerad[ao])\b/i.test(orig);
    const userWantsNightcore = /\bnightcore\b/i.test(orig);
    const userWantsRemix = /\b(remix|mix|mashup)\b/i.test(orig);
    const userWantsCover = /\b(cover|tribute|ac[uú]stic[ao])\b/i.test(orig);
    const userWantsLive = /\b(live|ao\s*vivo|en\s*vivo|show)\b/i.test(orig);
    const userWantsInstrumental = /\b(instrumental|karaoke|playback)\b/i.test(orig);
    const userWantsLyrics = /\b(lyrics?|letras?)\b/i.test(orig);

    const scored = candidates.map(item => {
      let score = 1000;
      const title = (item.title || '').toLowerCase();
      const channel = (item.channel || '').toLowerCase();

      // Correspondência com palavras-chave principais
      const coreWords = core.split(/\s+/).filter(w => w.length > 2);
      let matchCount = 0;
      for (const w of coreWords) {
        if (title.includes(w)) matchCount += 30;
        if (channel.includes(w)) matchCount += 20;
      }
      score += matchCount;

      // 1. Gravação Original / Áudio Oficial / Clipe Oficial
      if (/official\s+(audio|video|music\s+video)|áudio\s+oficial|clipe\s+oficial|vídeo\s+oficial/i.test(title)) {
        score += 300;
      }
      if (title.includes('(official)') || title.includes('[official]') || title.includes('(oficial)') || title.includes('[oficial]')) {
        score += 180;
      }
      if (channel.includes(' - topic') || channel.includes('vevo')) {
        score += 200;
      }
      if (coreWords.some(w => channel.includes(w))) {
        score += 150;
      }

      // Vídeo com letra
      if (/\b(lyrics?|letras?)\b/i.test(title)) {
        if (userWantsLyrics) {
          score += 120;
        } else {
          score -= 50; // Leve preferência pela gravação pura
        }
      }

      // Penalidades severas para versões alternativas quando NÃO foram expressamente solicitadas
      if (!userWantsSlowed && /\b(slowed|reverb)\b/i.test(title)) {
        score -= 900;
      }
      if (!userWantsSpedUp && /\b(sped\s*up|speed\s*up|acelerad[ao])\b/i.test(title)) {
        score -= 900;
      }
      if (!userWantsNightcore && /\bnightcore\b/i.test(title)) {
        score -= 950;
      }
      if (!userWantsRemix && /\b(remix|mashup|club\s+mix)\b/i.test(title)) {
        score -= 700;
      }
      if (!userWantsCover && /\b(cover|tribute)\b/i.test(title)) {
        score -= 600;
      }
      if (!userWantsLive && /\b(live|ao\s*vivo|en\s*vivo|concert)\b/i.test(title)) {
        score -= 400;
      }
      if (!userWantsInstrumental && /\b(instrumental|karaoke|playback)\b/i.test(title)) {
        score -= 500;
      }
      if (/\b(8d\s+audio|bass\s+boosted|fan\s*made|amv)\b/i.test(title)) {
        score -= 600;
      }

      return {
        ...item,
        score
      };
    });

    // Ordenar decrescente por relevância
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  /**
   * Pesquisa no YouTube e retorna os resultados ordenados por relevância e qualidade
   * Retorna lista de até maxResults (padrão: 10): { index, videoId, url, title, channel, duration, views, thumbnailUrl }
   */
  async searchYouTube(query, maxResults = 10) {
    if (!query || typeof query !== 'string') return [];
    const parsed = this.parseSearchQuery(query);
    const searchTarget = parsed.coreQuery || query.trim();

    return new Promise((resolve) => {
      try {
        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTarget)}`;
        const req = https.get(searchUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept-Language': 'pt-PT,pt;q=0.9,en-US;q=0.8,en;q=0.7',
            'Cache-Control': 'no-cache'
          },
          timeout: 8000
        }, (res) => {
          let html = '';
          res.on('data', chunk => { html += chunk; });
          res.on('end', () => {
            try {
              const rawCandidates = [];
              const match = html.match(/var ytInitialData = ({.*?});<\/script>/s) || html.match(/ytInitialData = ({.*?});/s);
              if (match) {
                const data = JSON.parse(match[1]);
                const sections = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
                for (const sec of sections) {
                  const items = sec.itemSectionRenderer?.contents || [];
                  for (const item of items) {
                    const vr = item.videoRenderer;
                    if (vr && vr.videoId && vr.title?.runs?.[0]?.text) {
                      rawCandidates.push({
                        videoId: vr.videoId,
                        url: `https://www.youtube.com/watch?v=${vr.videoId}`,
                        title: vr.title.runs[0].text,
                        channel: vr.ownerText?.runs?.[0]?.text || '',
                        duration: vr.lengthText?.simpleText || '',
                        views: vr.viewCountText?.simpleText || '',
                        thumbnailUrl: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`
                      });
                      if (rawCandidates.length >= 25) break;
                    }
                  }
                  if (rawCandidates.length >= 25) break;
                }
              }

              if (rawCandidates.length === 0) {
                // Fallback Regex
                const regex = /"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"(.*?)"\}\].*?"ownerText":\{"runs":\[\{"text":"(.*?)"\}/gs;
                let m;
                while ((m = regex.exec(html)) !== null && rawCandidates.length < 20) {
                  rawCandidates.push({
                    videoId: m[1],
                    url: `https://www.youtube.com/watch?v=${m[1]}`,
                    title: m[2],
                    channel: m[3],
                    duration: '',
                    views: '',
                    thumbnailUrl: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`
                  });
                }
              }

              const ranked = this._rankSearchResults(rawCandidates, query, searchTarget);
              const finalResults = ranked.slice(0, maxResults).map((item, idx) => ({
                index: idx + 1,
                videoId: item.videoId,
                url: item.url,
                title: item.title,
                channel: item.channel,
                duration: item.duration,
                views: item.views,
                thumbnailUrl: item.thumbnailUrl
              }));

              return resolve(finalResults);
            } catch (err) {
              console.warn('[MEDIA] Falha ao processar HTML da busca do YouTube:', err.message);
              resolve([]);
            }
          });
        });

        req.on('error', (err) => {
          console.warn('[MEDIA] Erro na requisição de busca do YouTube:', err.message);
          resolve([]);
        });

        req.on('timeout', () => {
          req.destroy();
          resolve([]);
        });
      } catch (err) {
        console.warn('[MEDIA] Exceção em searchYouTube:', err.message);
        resolve([]);
      }
    });
  }

  /**
   * 1. DOWNLOAD DE MÚSICA COM CAPA E DADOS ORIGINAIS (!play / !musica)
   * 
   * Retorna:
   * - title: Título original da música (extraído dos metadados da fonte)
   * - artist: Nome real do artista/canal
   * - duration: Duração formatada
   * - views: Total de visualizações
   * - thumbnailPath: Foto da capa/thumbnail salva em JPEG
   * - audioPath: Arquivo MP3 pronto para envio com tags ID3v2.3
   * - mimeType: 'audio/mpeg'
   */
  async downloadSong(queryOrUrl) {
    const isUrl = /^https?:\/\//i.test(queryOrUrl.trim());
    const uniqueId = `song_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const outputTemplate = path.join(this.tempDir, `${uniqueId}.%(ext)s`);

    const ffmpegLocationArgs = this.ffmpegLocation ? ['--ffmpeg-location', this.ffmpegLocation] : [];
    const cookiesPath = path.join(__dirname, '..', 'cookies.txt');
    const cookiesArgs = fs.existsSync(cookiesPath) ? ['--cookies', cookiesPath] : [];

    // Argumentos otimizados para yt-dlp e ffmpeg
    // Extrai o melhor áudio, converte para mp3 128k com tags ID3v2.3 de alta compatibilidade
    const baseArgs = [
      '--write-info-json',
      '--write-thumbnail',
      '--no-warnings',
      '--extract-audio',
      '--audio-format', 'mp3',
      '--audio-quality', '128K',
      '--geo-bypass',
      '--force-ipv4',
      '--no-check-certificates',
      '--age-limit', '99',
      '--socket-timeout', '30',
      '--postprocessor-args', 'ffmpeg:-id3v2_version 3 -write_id3v1 1',
      ...ffmpegLocationArgs,
      '--max-filesize', '40M',
      '-o', outputTemplate
    ];

    let meta = null;
    let expectedMp3 = path.join(this.tempDir, `${uniqueId}.mp3`);
    let thumbPath = path.join(this.tempDir, `${uniqueId}_thumb.jpg`);

    try {
      let downloadSuccess = false;
      let lastErr = null;

      const rawQuery = queryOrUrl.trim();

      // Se for link do YouTube, tentar obter metadados via oEmbed para garantir fallback no SoundCloud
      let ytMeta = null;
      let cleanYtTitle = '';
      let ytSearchResult = null;

      if (isUrl && /youtube\.com|youtu\.be/i.test(rawQuery)) {
        try {
          ytMeta = await this.fetchYoutubeOembed(rawQuery);
          if (ytMeta?.title) {
            cleanYtTitle = ytMeta.title
              .replace(/\(Official (Video|Audio|Music Video|Lyric Video|Remix)\)/gi, '')
              .replace(/\[Official (Video|Audio|Music Video|Lyric Video|Remix)\]/gi, '')
              .replace(/\((Video Oficial|Áudio Oficial|Clipe Oficial|Ao Vivo|Live)\)/gi, '')
              .replace(/\[(Video Oficial|Áudio Oficial|Clipe Oficial|Ao Vivo|Live)\]/gi, '')
              .replace(/\s+/g, ' ')
              .trim();
          }
        } catch (e) {
          console.warn('[MEDIA] Aviso ao consultar oEmbed do YouTube:', e.message);
        }
      } else if (!isUrl) {
        // Pesquisa no YouTube para garantir a correspondência EXATA da música que o utilizador pediu!
        try {
          const ytResults = await this.searchYouTube(rawQuery);
          if (ytResults && ytResults.length > 0) {
            ytSearchResult = ytResults[0];
            console.log(`[MEDIA] YouTube encontrou correspondência exata: "${ytSearchResult.title}" de "${ytSearchResult.channel}"`);
            cleanYtTitle = ytSearchResult.title
              .replace(/\(Official (Video|Audio|Music Video|Lyric Video|Remix)\)/gi, '')
              .replace(/\[Official (Video|Audio|Music Video|Lyric Video|Remix)\]/gi, '')
              .replace(/\((Video Oficial|Áudio Oficial|Clipe Oficial|Ao Vivo|Live)\)/gi, '')
              .replace(/\[(Video Oficial|Áudio Oficial|Clipe Oficial|Ao Vivo|Live)\]/gi, '')
              .replace(/\s+/g, ' ')
              .trim();
          }
        } catch (e) {
          console.warn('[MEDIA] Aviso na pesquisa do YouTube:', e.message);
        }
      }

      // REGRA FUNDAMENTAL: É proibido substituir silenciosamente a música por outra do SoundCloud!
      // Se for link ou resultado de !opt: descarrega estritamente o stream daquele conteúdo original.
      const sourcesToTry = [];
      if (isUrl) {
        sourcesToTry.push({
          source: rawQuery,
          extraArgs: [
            '--no-playlist',
            ...cookiesArgs,
            '--extractor-args', 'youtube:player_client=android,web;player_skip=configs'
          ]
        });
      } else {
        if (ytSearchResult?.url) {
          sourcesToTry.push({
            source: ytSearchResult.url,
            extraArgs: [
              '--no-playlist',
              ...cookiesArgs,
              '--extractor-args', 'youtube:player_client=android,web;player_skip=configs'
            ]
          });
        } else {
          sourcesToTry.push({
            source: `ytsearch1:${rawQuery}`,
            extraArgs: [
              '--no-playlist',
              ...cookiesArgs,
              '--extractor-args', 'youtube:player_client=android,web;player_skip=configs'
            ]
          });
        }
      }

      for (const item of sourcesToTry) {
        try {
          console.log(`[MEDIA] A descarregar áudio de: ${item.source}`);
          await this._spawnProcess(this.ytdlpPath, [...baseArgs, ...item.extraArgs, item.source], { timeoutMs: 90000 });
          downloadSuccess = true;
          break;
        } catch (err) {
          lastErr = err;
          // Se o áudio foi descarregado apesar do código de saída do yt-dlp (ex: 1º resultado DRM pulado com sucesso para o 2º)
          const foundAudio = fs.readdirSync(this.tempDir).some(f => f.startsWith(uniqueId) && /\.(mp3|m4a|webm|opus)$/i.test(f));
          if (foundAudio) {
            console.log(`[MEDIA] Áudio gerado com sucesso na fonte: ${item.source}`);
            downloadSuccess = true;
            break;
          }
          console.warn(`[MEDIA] Falha na fonte (${item.source}): ${err.message}`);
        }
      }

      if (!downloadSuccess) {
        throw lastErr || new Error('Não foi possível obter o áudio da música.');
      }

      // 1. Procurar e ler metadados do arquivo .info.json gerado pelo yt-dlp
      try {
        const infoFiles = fs.readdirSync(this.tempDir).filter(f => f.startsWith(uniqueId) && f.endsWith('.info.json'));
        if (infoFiles.length > 0) {
          const infoPath = path.join(this.tempDir, infoFiles[0]);
          const raw = JSON.parse(fs.readFileSync(infoPath, 'utf-8'));
          if (raw && raw._type === 'playlist' && Array.isArray(raw.entries) && raw.entries.length > 0) {
            // Procura a entrada válida cujo título é REAL (não premium, com título diferente da busca)
            const validEntry = raw.entries.find(e => e && e.title && e.title.trim().toLowerCase() !== rawQuery.toLowerCase() && !e.is_premium)
              || raw.entries.find(e => e && e.title && !e.is_premium)
              || raw.entries.find(e => e && e.title && e.title.trim().toLowerCase() !== rawQuery.toLowerCase())
              || raw.entries[0];
            meta = validEntry || raw;
          } else {
            meta = raw;
          }
          try { fs.unlinkSync(infoPath); } catch {}
        }
      } catch (e) {
        console.warn('[MEDIA] Falha ao processar info.json:', e.message);
      }

      // 2. Extrair título e artista ORIGINAIS dos metadados
      let songTitle = meta?.track || meta?.title || '';
      let songArtist = meta?.artist || meta?.uploader || meta?.channel || meta?.creator || '';

      // Se obtivemos correspondência exata no YouTube (via busca ou oEmbed), priorizá-la!
      if (ytSearchResult) {
        songTitle = cleanYtTitle || ytSearchResult.title;
        if (ytSearchResult.channel) songArtist = ytSearchResult.channel;
      } else if (ytMeta?.title) {
        songTitle = cleanYtTitle || ytMeta.title;
        if (ytMeta.author) songArtist = ytMeta.author;
      }

      // Se o título ainda for idêntico à busca do usuário, procurar nas entries por título real
      if (!songTitle || songTitle.trim().toLowerCase() === rawQuery.toLowerCase()) {
        if (meta?.entries && Array.isArray(meta.entries)) {
          const alt = meta.entries.find(e => e && e.title && e.title.trim().toLowerCase() !== rawQuery.toLowerCase());
          if (alt) {
            songTitle = alt.track || alt.title || songTitle;
            songArtist = alt.artist || alt.uploader || songArtist;
          }
        }
      }

      if (!songArtist) songArtist = 'EXIT 8 Music';
      if (!songTitle) songTitle = isUrl ? 'Música' : queryOrUrl.trim();
      let songDuration = (ytSearchResult && ytSearchResult.duration) ? ytSearchResult.duration : this._formatDuration(meta?.duration);
      let songViews = (ytSearchResult && ytSearchResult.views) ? ytSearchResult.views : this._formatViews(meta?.view_count);

      // 3. Localizar o arquivo de áudio de saída gerado
      if (!fs.existsSync(expectedMp3)) {
        const candidates = fs.readdirSync(this.tempDir).filter(f => f.startsWith(uniqueId) && f.endsWith('.mp3'));
        if (candidates.length > 0) {
          expectedMp3 = path.join(this.tempDir, candidates[0]);
        } else {
          // Fallback resiliente: se yt-dlp descarregou formato alternativo (.m4a, .webm, .opus, etc.), converter imediatamente com FFmpeg
          const rawCandidates = fs.readdirSync(this.tempDir).filter(f => f.startsWith(uniqueId) && /\.(m4a|webm|opus|ogg|aac|wav|flac)$/i.test(f));
          if (rawCandidates.length > 0) {
            const rawAudioPath = path.join(this.tempDir, rawCandidates[0]);
            try {
              console.log(`[MEDIA] A converter áudio bruto (${rawCandidates[0]}) para MP3 via FFmpeg...`);
              const convertedMp3 = await this.convertToMp3(rawAudioPath, { title: songTitle, artist: songArtist });
              fs.copyFileSync(convertedMp3, expectedMp3);
              try { fs.unlinkSync(convertedMp3); } catch {}
              try { fs.unlinkSync(rawAudioPath); } catch {}
            } catch (convErr) {
              console.warn('[MEDIA] Falha na conversão de fallback para MP3:', convErr.message);
            }
          }
        }
      }

      if (!fs.existsSync(expectedMp3)) {
        throw new Error('O arquivo de áudio não foi gerado pelo conversor.');
      }

      // 3.5. Extrair metadados reais do próprio ficheiro MP3 via FFprobe como garantia final
      try {
        const probed = await this.getAudioMetadata(expectedMp3);
        if (probed) {
          if (probed.title && probed.title.trim().toLowerCase() !== rawQuery.toLowerCase()) {
            songTitle = probed.title.trim();
          }
          if (probed.artist && probed.artist !== 'EXIT 8 Music' && probed.artist.trim().length > 1) {
            songArtist = probed.artist.trim();
          }
          if (probed.duration && (!meta?.duration || meta.duration <= 0)) {
            songDuration = this._formatDuration(probed.duration);
          }
        }
      } catch (probeErr) {
        console.warn('[MEDIA] Aviso no probe de metadados:', probeErr.message);
      }

      // 4. Localizar ou descarregar a foto da capa / miniatura
      let thumbFound = false;
      const thumbCandidates = fs.readdirSync(this.tempDir).filter(f =>
        f.startsWith(uniqueId) && /\.(jpg|jpeg|png|webp)$/i.test(f) && !f.endsWith('.mp3')
      );

      if (thumbCandidates.length > 0) {
        const foundFile = path.join(this.tempDir, thumbCandidates[0]);
        const ext = path.extname(foundFile).toLowerCase();
        if (ext === '.jpg' || ext === '.jpeg') {
          try { fs.renameSync(foundFile, thumbPath); thumbFound = true; } catch {}
        } else {
          try {
            await this.convertImageToJpg(foundFile, thumbPath);
            try { fs.unlinkSync(foundFile); } catch {}
            thumbFound = fs.existsSync(thumbPath);
          } catch {}
        }
      }

      // Fallback para download via URL de thumbnail nos metadados ou YouTube
      if (!thumbFound) {
        const thumbUrl = ytSearchResult?.thumbnailUrl || ytMeta?.thumbnailUrl || meta?.thumbnail || (Array.isArray(meta?.thumbnails) && meta.thumbnails.length > 0 ? meta.thumbnails[meta.thumbnails.length - 1].url : null);
        if (thumbUrl) {
          try {
            const rawThumb = path.join(this.tempDir, `${uniqueId}_rawthumb`);
            await this.downloadImageFile(thumbUrl, rawThumb);
            await this.convertImageToJpg(rawThumb, thumbPath);
            try { fs.unlinkSync(rawThumb); } catch {}
            thumbFound = fs.existsSync(thumbPath);
          } catch (thumbErr) {
            console.warn('[MEDIA] Falha ao descarregar miniatura da música:', thumbErr.message);
          }
        }
      }

      return {
        uniqueId,
        title: songTitle,
        artist: songArtist,
        duration: songDuration,
        views: songViews,
        thumbnailPath: thumbFound && fs.existsSync(thumbPath) ? thumbPath : null,
        audioPath: expectedMp3,
        mimeType: 'audio/mpeg'
      };
    } catch (err) {
      // Limpeza de emergência imediata de todos os ficheiros temporários deste pedido
      this.cleanupJobFiles(uniqueId, [expectedMp3, thumbPath]);
      throw err;
    }
  }

  /**
   * 2. DOWNLOAD UNIVERSAL DE VÍDEOS (!video, !insta, !tiktok, !fb, !yt)
   * 
   * Suporta:
   * - Instagram (Reels, Posts)
   * - TikTok
   * - Facebook
   * - YouTube / YouTube Shorts
   * - Twitter / X
   */
  async downloadVideo(url, options = {}) {
    if (!url || typeof url !== 'string' || !url.trim()) {
      throw new Error('URL de vídeo ou termo de pesquisa não fornecido.');
    }

    let cleanUrl = url.trim();

    // Se o utilizador digitou o nome de um vídeo em vez de URL, fazer busca no YouTube para obter o link exato!
    if (!/^https?:\/\//i.test(cleanUrl)) {
      const searchResults = await this.searchYouTube(cleanUrl);
      if (!searchResults || searchResults.length === 0) {
        throw new Error(`Nenhum vídeo foi encontrado no YouTube para "${cleanUrl}".`);
      }
      console.log(`[VIDEO] Pesquisa resolvida para o vídeo exato: "${searchResults[0].title}" (${searchResults[0].url})`);
      cleanUrl = searchResults[0].url;
    }

    // Sanitização e normalização de URLs do Instagram (remove parâmetros de rastreamento ?igsh=... e padroniza rota)
    const isInstagram = /instagram\.com|instagr\.am/i.test(cleanUrl);
    const isYouTube = /youtube\.com|youtu\.be/i.test(cleanUrl);

    if (isInstagram) {
      try {
        const u = new URL(cleanUrl);
        const parts = u.pathname.split('/').filter(Boolean);
        if (parts.length >= 2) {
          const type = (parts[0] === 'reels' || parts[0] === 'share') ? 'reel' : parts[0];
          const code = (type === 'reel' && parts[0] === 'share') ? parts[2] : parts[1];
          if (code) {
            cleanUrl = `https://www.instagram.com/${type}/${code}/`;
          }
        }
      } catch {}
    }

    const uniqueId = `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const outputTemplate = path.join(this.tempDir, `${uniqueId}.%(ext)s`);

    const ffmpegLocationArgs = this.ffmpegLocation ? ['--ffmpeg-location', this.ffmpegLocation] : [];

    // Formato: Para Instagram/redes com vídeo único pré-combinado, prioriza mp4 nativo de melhor qualidade
    // Para YouTube, combina melhor faixa de vídeo até 1080p + melhor áudio
    const formatSelector = isInstagram
      ? 'b[ext=mp4]/best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best'
      : 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/b[ext=mp4]/best[height<=1080][ext=mp4]/best';

    const cookiesPath = path.join(__dirname, '..', 'cookies.txt');
    const cookiesArgs = fs.existsSync(cookiesPath) ? ['--cookies', cookiesPath] : [];

    let extraArgs = [
      ...cookiesArgs,
      '--geo-bypass',
      '--force-ipv4',
      '--no-check-certificates',
      '--age-limit', '99',
      '--socket-timeout', '35'
    ];

    if (isYouTube) {
      extraArgs.push(
        '--extractor-args',
        'youtube:player_client=ios,android;player_skip=configs'
      );
    } else if (isInstagram) {
      extraArgs.push(
        '--add-header', 'User-Agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        '--add-header', 'Referer:https://www.instagram.com/',
        '--extractor-args', 'instagram:api=graphql'
      );
    }

    const args = [
      '--no-playlist',
      '--write-info-json',
      '--write-thumbnail',
      '--no-warnings',
      '-f', formatSelector,
      '--merge-output-format', 'mp4',
      ...ffmpegLocationArgs,
      ...extraArgs,
      '--max-filesize', '50M',
      '-o', outputTemplate,
      cleanUrl
    ];

    let meta = null;
    let expectedMp4 = path.join(this.tempDir, `${uniqueId}.mp4`);
    let thumbPath = path.join(this.tempDir, `${uniqueId}_thumb.jpg`);

    try {
      try {
        await this._spawnProcess(this.ytdlpPath, args, { timeoutMs: 95000 });
      } catch (firstErr) {
        // Se for Instagram e falhar na rota padrão, tenta com perfil mobile do iPhone
        if (isInstagram) {
          console.log('[MEDIA] A tentar download alternativo do Instagram com perfil mobile...');
          const mobileArgs = [
            '--no-playlist',
            '--write-info-json',
            '--write-thumbnail',
            '--no-warnings',
            '--geo-bypass',
            '--force-ipv4',
            '--no-check-certificates',
            '--add-header', 'User-Agent:Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
            '--add-header', 'Referer:https://www.instagram.com/',
            '-f', 'b[ext=mp4]/best',
            ...ffmpegLocationArgs,
            '-o', outputTemplate,
            cleanUrl
          ];
          await this._spawnProcess(this.ytdlpPath, mobileArgs, { timeoutMs: 70000 });
        } else {
          throw firstErr;
        }
      }

      // 1. Procurar e ler metadados do arquivo .info.json
      try {
        const infoFiles = fs.readdirSync(this.tempDir).filter(f => f.startsWith(uniqueId) && f.endsWith('.info.json'));
        if (infoFiles.length > 0) {
          const infoPath = path.join(this.tempDir, infoFiles[0]);
          const raw = JSON.parse(fs.readFileSync(infoPath, 'utf-8'));
          if (raw && raw._type === 'playlist' && Array.isArray(raw.entries) && raw.entries.length > 0) {
            meta = raw.entries[0];
          } else {
            meta = raw;
          }
          try { fs.unlinkSync(infoPath); } catch {}
        }
      } catch {}

      if (!fs.existsSync(expectedMp4)) {
        const candidates = fs.readdirSync(this.tempDir).filter(f => f.startsWith(uniqueId) && (f.endsWith('.mp4') || f.endsWith('.mkv')));
        if (candidates.length > 0) {
          expectedMp4 = path.join(this.tempDir, candidates[0]);
        } else {
          throw new Error('O vídeo não pôde ser baixado ou processado.');
        }
      }

      // Se for MKV ou outro contêiner, remux para MP4 com FFmpeg
      if (!expectedMp4.endsWith('.mp4')) {
        const remuxed = path.join(this.tempDir, `${uniqueId}_remux.mp4`);
        await this._spawnProcess(this.ffmpegPath, [
          '-y', '-i', expectedMp4,
          '-c', 'copy',
          remuxed
        ], { timeoutMs: 30000 });
        try { fs.unlinkSync(expectedMp4); } catch {}
        expectedMp4 = remuxed;
      }

      // Verificar tamanho do vídeo
      let stats = fs.statSync(expectedMp4);
      let sizeMb = stats.size / 1024 / 1024;

      // WhatsApp suporta vídeos até 45MB. Se passar de 45MB, comprime mantendo alta definição!
      if (sizeMb > 45) {
        console.log(`[MEDIA] Vídeo tem ${sizeMb.toFixed(1)}MB (>45MB). A comprimir para WhatsApp...`);
        const compressed = path.join(this.tempDir, `${uniqueId}_comp.mp4`);
        await this.compressVideo(expectedMp4, compressed, 40);
        if (fs.existsSync(compressed)) {
          try { fs.unlinkSync(expectedMp4); } catch {}
          expectedMp4 = compressed;
          stats = fs.statSync(expectedMp4);
          sizeMb = stats.size / 1024 / 1024;
        }
      }

      const videoTitle = meta?.title || (isInstagram ? 'Vídeo do Instagram' : 'Vídeo Baixado');
      const videoDuration = this._formatDuration(meta?.duration);

      // Baixar ou localizar miniatura em JPEG
      let thumbFound = false;
      const thumbCandidates = fs.readdirSync(this.tempDir).filter(f =>
        f.startsWith(uniqueId) && /\.(jpg|jpeg|png|webp)$/i.test(f) && !f.endsWith('.mp4')
      );

      if (thumbCandidates.length > 0) {
        const foundFile = path.join(this.tempDir, thumbCandidates[0]);
        const ext = path.extname(foundFile).toLowerCase();
        if (ext === '.jpg' || ext === '.jpeg') {
          try { fs.renameSync(foundFile, thumbPath); thumbFound = true; } catch {}
        } else {
          try {
            await this.convertImageToJpg(foundFile, thumbPath);
            try { fs.unlinkSync(foundFile); } catch {}
            thumbFound = fs.existsSync(thumbPath);
          } catch {}
        }
      }

      if (!thumbFound && meta?.thumbnail) {
        try {
          const rawThumb = path.join(this.tempDir, `${uniqueId}_rawthumb`);
          await this.downloadImageFile(meta.thumbnail, rawThumb);
          await this.convertImageToJpg(rawThumb, thumbPath);
          try { fs.unlinkSync(rawThumb); } catch {}
          thumbFound = fs.existsSync(thumbPath);
        } catch {
          thumbFound = false;
        }
      }

      return {
        uniqueId,
        title: videoTitle,
        duration: videoDuration,
        sizeMb: sizeMb.toFixed(1),
        videoPath: expectedMp4,
        thumbnailPath: thumbPath && fs.existsSync(thumbPath) ? thumbPath : null,
        mimeType: 'video/mp4'
      };
    } catch (err) {
      // Limpeza de emergência imediata de todos os ficheiros temporários deste pedido
      this.cleanupJobFiles(uniqueId, [expectedMp4, thumbPath]);
      throw err;
    }
  }

  /**
   * 3. CONVERSÃO PARA NOTA DE VOZ WHATSAPP (PTT OPUS OGG)
   */
  async convertToVoice(inputPath) {
    if (!fs.existsSync(inputPath)) throw new Error('Arquivo de entrada não encontrado');

    const outPath = path.join(this.tempDir, `voice_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.ogg`);
    
    // Parâmetros estritos para WhatsApp PTT
    // -c:a libopus -b:a 32k -vbr on -ar 48000 -ac 1
    const args = [
      '-y',
      '-i', inputPath,
      '-vn',
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-vbr', 'on',
      '-compression_level', '10',
      '-ar', '48000',
      '-ac', '1',
      outPath
    ];

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: 60000 });
    if (!fs.existsSync(outPath)) throw new Error('Falha na conversão para nota de voz.');

    return outPath;
  }

  /**
   * 4. CONVERSÃO PARA MP3 DE ALTA COMPATIBILIDADE COM TAGS ID3v2.3
   */
  async convertToMp3(inputPath, meta = {}) {
    if (!fs.existsSync(inputPath)) throw new Error('Arquivo de entrada não encontrado');

    const outPath = path.join(this.tempDir, `mp3_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.mp3`);
    
    const metaArgs = [
      '-id3v2_version', '3',
      '-write_id3v1', '1'
    ];
    if (meta.title) metaArgs.push('-metadata', `title=${meta.title}`);
    if (meta.artist) metaArgs.push('-metadata', `artist=${meta.artist}`);
    metaArgs.push('-metadata', 'album=EXIT 8 Music');

    const args = [
      '-y',
      '-i', inputPath,
      '-vn',
      '-c:a', 'libmp3lame',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      ...metaArgs,
      outPath
    ];

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: 60000 });
    if (!fs.existsSync(outPath)) throw new Error('Falha na conversão para MP3.');

    return outPath;
  }

  /**
   * 5. COMPRESSÃO DE VÍDEO INTELIGENTE
   */
  async compressVideo(inputPath, outputPath, targetMaxMb = 40) {
    if (!fs.existsSync(inputPath)) throw new Error('Arquivo de vídeo não encontrado');

    const target = outputPath || path.join(this.tempDir, `comp_${Date.now()}.mp4`);

    // Mantém alta definição (até 1080p), CRF 23 (excelente qualidade visual), áudio aac 128k
    const args = [
      '-y',
      '-i', inputPath,
      '-vf', "scale='min(1080,iw)':-2",
      '-c:v', 'libx264',
      '-crf', '23',
      '-preset', 'fast',
      '-threads', '2',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      target
    ];

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: 90000 });
    return target;
  }

  /**
   * 6. CORTE DE ÁUDIO OU VÍDEO (TRIM)
   */
  /**
   * 6.1. DETETA SE O FICHEIRO TEM STREAM DE ÁUDIO
   */
  async hasAudioStream(inputPath) {
    if (!fs.existsSync(inputPath)) return false;
    try {
      const res = await this._spawnProcess(this.ffprobePath, [
        '-v', 'error',
        '-select_streams', 'a',
        '-show_entries', 'stream=codec_name',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        inputPath
      ], { timeoutMs: 10000 });
      return Boolean(res && res.stdout && res.stdout.trim().length > 0);
    } catch {
      return false;
    }
  }

  async trimMedia(inputPath, startTime, endTime) {
    if (!fs.existsSync(inputPath)) throw new Error('Arquivo de entrada não encontrado');

    const ext = path.extname(inputPath) || '.mp4';
    const outPath = path.join(this.tempDir, `cut_${Date.now()}${ext}`);

    const args = [
      '-y',
      '-ss', String(startTime),
      '-to', String(endTime),
      '-i', inputPath,
      '-c', 'copy',
      outPath
    ];

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: 45000 });
    if (!fs.existsSync(outPath)) throw new Error('Falha ao cortar mídia.');

    return outPath;
  }

  /**
   * Deteta a área útil (não-transparente ou sem barras uniformes) para enquadramento 90-95% em 512x512.
   * Para animações, calcula a união das bounding boxes de todos os frames para evitar saltos/cortes.
   */
  async getMediaDurationSeconds(inputPath) {
    if (!inputPath || !fs.existsSync(inputPath)) return null;
    try {
      const { stdout } = await execFileAsyncMp(
        this.ffprobePath || 'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', inputPath],
        { timeout: 8000, maxBuffer: 256 * 1024 }
      );
      const val = parseFloat(String(stdout || '').trim());
      return Number.isFinite(val) && val > 0 ? val : null;
    } catch {
      return null;
    }
  }

  async _detectStickerCrop(inputPath, isAnimated = false, durationStr = '9.0') {
    return detectUnionStickerCrop(this.ffmpegPath || 'ffmpeg', this.ffprobePath || 'ffprobe', inputPath, {
      isAnimated,
      durationStr
    });
  }

  /**
   * 7. CRIADOR DE STICKERS WEBP (512x512) COM SUPORTE A FIGURINHAS ANIMADAS (ATÉ 9 SEGUNDOS)
   */
  async createStickerWebp(inputPath, isAnimated = false, maxDuration = MAX_ANIMATED_STICKER_DURATION_S, customDir = null) {
    if (!fs.existsSync(inputPath)) throw new Error('Arquivo de entrada não encontrado');

    const targetDir = customDir || this.tempDir;
    const outPath = path.join(targetDir, `stk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.webp`);
    const durationStr = Number(maxDuration || MAX_ANIMATED_STICKER_DURATION_S).toFixed(2);

    let cropExpr = null;
    let args = [];
    if (isAnimated) {
      // Passagem única FFmpeg (evita 2 descodificações prévias de cropdetect que consumiam >20s na VPS)
      const animVf = 'fps=10,scale=486:486:force_original_aspect_ratio=decrease:flags=bilinear,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
      args = [
        '-y',
        '-v', 'error',
        '-threads', '2',
        '-t', durationStr,
        '-i', inputPath,
        '-vcodec', 'libwebp',
        '-filter:v', animVf,
        '-lossless', '0',
        '-compression_level', '1',
        '-q:v', '35',
        '-loop', '0',
        '-an',
        outPath
      ];
    } else {
      cropExpr = await this._detectStickerCrop(inputPath, false, durationStr);
      const vf = buildStickerFilterChain({
        cropExpr,
        targetContentSize: 486,
        canvasSize: 512
      });
      args = [
        '-y',
        '-i', inputPath,
        '-vcodec', 'libwebp',
        '-filter:v', vf,
        '-lossless', '1',
        '-q:v', '85',
        '-an',
        outPath
      ];
    }

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: isAnimated ? 60000 : 45000 });
    if (!fs.existsSync(outPath)) throw new Error('Falha ao gerar figurinha WebP.');

    // No máximo UMA conversão determinística de fallback se exceder 740 KB (sem loops sucessivos)
    if (isAnimated && fs.existsSync(outPath)) {
      const stat = fs.statSync(outPath);
      if (stat.size > 740 * 1024) {
        console.log(`[STICKER] WebP animado com ${(stat.size / 1024).toFixed(0)}KB (>740KB). A aplicar 1 conversão determinística compatível...`);
        const fallbackPath = path.join(targetDir, `stk_opt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.webp`);
        const optVf = 'fps=8,scale=384:384:force_original_aspect_ratio=decrease:flags=bilinear,scale=486:486:force_original_aspect_ratio=decrease:flags=bilinear,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
        const optArgs = [
          '-y',
          '-t', durationStr,
          '-i', inputPath,
          '-vcodec', 'libwebp',
          '-filter:v', optVf,
          '-lossless', '0',
          '-threads', '2', '-compression_level', '4',
          '-q:v', '24',
          '-loop', '0',
          '-an',
          fallbackPath
        ];
        await this._spawnProcess(this.ffmpegPath, optArgs, { timeoutMs: 35000 });
        if (fs.existsSync(fallbackPath) && fs.statSync(fallbackPath).size <= 950 * 1024) {
          try { fs.unlinkSync(outPath); } catch {}
          return fallbackPath;
        }
        try { if (fs.existsSync(fallbackPath)) fs.unlinkSync(fallbackPath); } catch {}
        try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
        throw new Error('O sticker animado excedeu o limite técnico do WhatsApp mesmo após a conversão compatível. Envia um vídeo mais curto ou com menos movimento.');
      }
    }

    return outPath;
  }
}

const mediaProcessor = new MediaProcessor();

module.exports = {
  MediaProcessor,
  mediaProcessor,
  MAX_ANIMATED_STICKER_DURATION_S
};
