/**
 * EXIT 8 — HTTP Utilities para Download Engine
 * Download seguro, controle de streaming, limites de tamanho, proteção SSRF e deteção por magic bytes.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

// Lista de faixas IP privadas para proteção contra SSRF
const PRIVATE_IP_REGEX = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|::1|fc00:)/i;

/**
 * Valida se um URL é seguro para requisição externa
 */
function isSafeUrl(rawUrl) {
  try {
    let cleanUrl = rawUrl;
    if (typeof cleanUrl === 'string' && !cleanUrl.includes('?') && /(\.[a-z]{2,5})&/i.test(cleanUrl)) {
      cleanUrl = cleanUrl.replace(/(\.[a-z]{2,5})&/i, '$1/?');
    }
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (PRIVATE_IP_REGEX.test(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Detecta o tipo real de ficheiro (MIME e extensão) a partir dos magic bytes no disco
 * Previne confusão crítica entre vídeos e imagens do Instagram/TikTok/Facebook.
 */
function detectFileType(filePath) {
  if (!fs.existsSync(filePath)) {
    return { isVideo: false, mimetype: 'application/octet-stream', ext: 'bin' };
  }

  try {
    const buf = Buffer.alloc(32);
    const fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, 32, 0);
    fs.closeSync(fd);

    if (bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { isVideo: false, mimetype: 'image/jpeg', ext: 'jpg' };
    }
    if (bytesRead >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { isVideo: false, mimetype: 'image/png', ext: 'png' };
    }
    if (bytesRead >= 12 && buf.toString('utf8', 0, 4) === 'RIFF' && buf.toString('utf8', 8, 12) === 'WEBP') {
      return { isVideo: false, mimetype: 'image/webp', ext: 'webp' };
    }
    if (bytesRead >= 4 && buf.toString('utf8', 0, 4) === 'GIF8') {
      return { isVideo: false, mimetype: 'image/gif', ext: 'gif' };
    }
    if (bytesRead >= 8 && (buf.toString('utf8', 4, 8) === 'ftyp' || buf.toString('utf8', 4, 8) === 'moov' || buf.toString('utf8', 4, 8) === 'mdat')) {
      return { isVideo: true, mimetype: 'video/mp4', ext: 'mp4' };
    }
    if (bytesRead >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      return { isVideo: true, mimetype: 'video/webm', ext: 'webm' };
    }
  } catch (err) {
    console.warn('[HTTP UTILS] Falha ao ler magic bytes:', err.message);
  }

  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) {
    return { isVideo: false, mimetype: ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`, ext };
  }
  return { isVideo: true, mimetype: 'video/mp4', ext: 'mp4' };
}

/**
 * Faz requisição HTTP/HTTPS retornando JSON
 */
async function fetchJson(rawUrl, options = {}) {
  let cleanUrl = rawUrl;
  if (typeof cleanUrl === 'string' && !cleanUrl.includes('?') && /(\.[a-z]{2,5})&/i.test(cleanUrl)) {
    cleanUrl = cleanUrl.replace(/(\.[a-z]{2,5})&/i, '$1/?');
  }
  if (!isSafeUrl(cleanUrl)) {
    throw new Error('URL inválido ou bloqueado por segurança.');
  }

  const timeoutMs = options.timeoutMs || 10000;
  const method = options.method || 'GET';
  const headers = Object.assign({
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*'
  }, options.headers || {});

  const postData = options.body ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body)) : null;
  if (postData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(postData);
  }

  return new Promise((resolve, reject) => {
    const parsed = new URL(cleanUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      method,
      headers,
      timeout: timeoutMs
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let redirectUrl = res.headers.location;
        if (!redirectUrl.startsWith('http')) {
          redirectUrl = new URL(redirectUrl, rawUrl).toString();
        }
        return fetchJson(redirectUrl, Object.assign({}, options, { timeoutMs: Math.max(2000, timeoutMs - 2000) }))
          .then(resolve)
          .catch(reject);
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`HTTP Status ${res.statusCode} de ${parsed.hostname}`));
      }

      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const parsedJson = JSON.parse(data);
          resolve(parsedJson);
        } catch (err) {
          reject(new Error(`Falha ao decodificar JSON de ${parsed.hostname}: ${err.message}`));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Timeout de requisição HTTP (${Math.round(timeoutMs / 1000)}s) em ${parsed.hostname}`));
    });

    req.on('error', (err) => {
      reject(new Error(`Erro de rede (${parsed.hostname}): ${err.message}`));
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

/**
 * Baixa um arquivo de URL com streaming direto para disco, verificação de tamanho máximo e timeout
 */
async function downloadFileFromUrl(rawUrl, destinationPath, options = {}) {
  let cleanUrl = rawUrl;
  if (typeof cleanUrl === 'string' && !cleanUrl.includes('?') && /(\.[a-z]{2,5})&/i.test(cleanUrl)) {
    cleanUrl = cleanUrl.replace(/(\.[a-z]{2,5})&/i, '$1/?');
  }
  if (!isSafeUrl(cleanUrl)) {
    throw new Error('URL de download inválido ou bloqueado por segurança.');
  }

  const timeoutMs = options.timeoutMs || 60000;
  const maxBytes = options.maxBytes || (50 * 1024 * 1024);
  let redirectCount = options.redirectCount || 0;

  if (redirectCount > 5) {
    throw new Error('Excesso de redirecionamentos HTTP (> 5).');
  }

  // 1. Tentar via axios (compatibilidade avançada com CDNs do Facebook/Instagram/TikTok)
  try {
    const axios = require('axios');
    const res = await axios({
      method: 'GET',
      url: cleanUrl,
      responseType: 'stream',
      timeout: timeoutMs,
      maxContentLength: maxBytes,
      maxBodyLength: maxBytes,
      headers: options.cleanHeaders ? (options.headers || {}) : Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,video/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Sec-Fetch-Dest': 'video',
        'Sec-Fetch-Mode': 'no-cors',
        'Sec-Fetch-Site': 'cross-site'
      }, options.headers || {})
    });

    const respCt = String(res.headers['content-type'] || '').toLowerCase();
    if (respCt.includes('text/html') || respCt.includes('application/json')) {
      try { res.data.destroy(); } catch {}
      throw new Error(`Servidor devolveu conteúdo inválido (${respCt}) em vez de ficheiro de mídia.`);
    }

    if (res.status === 200 && res.data) {
      const fileStream = fs.createWriteStream(destinationPath);
      let downloadedBytes = 0;
      let hasLimitError = false;

      await new Promise((resolve, reject) => {
        res.data.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          if (downloadedBytes > maxBytes) {
            hasLimitError = true;
            res.data.destroy();
            fileStream.destroy();
            try { if (fs.existsSync(destinationPath)) fs.unlinkSync(destinationPath); } catch {}
            return reject(new Error(`O download ultrapassou o limite de ${(maxBytes / 1024 / 1024).toFixed(1)} MB.`));
          }
        });
        res.data.pipe(fileStream);
        fileStream.on('finish', resolve);
        fileStream.on('error', reject);
        res.data.on('error', reject);
      });

      if (!hasLimitError && fs.existsSync(destinationPath) && fs.statSync(destinationPath).size > 0) {
        return { path: destinationPath, bytes: downloadedBytes };
      }
    }
  } catch (axiosErr) {
    if (axiosErr.message && axiosErr.message.includes('ultrapassou o limite')) {
      throw axiosErr;
    }
    // Fallback gracioso para cliente HTTP nativo
  }

  return new Promise((resolve, reject) => {
    const parsed = new URL(cleanUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.get({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': '*/*'
      },
      timeout: timeoutMs
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let redirectUrl = res.headers.location;
        if (!redirectUrl.startsWith('http')) {
          redirectUrl = new URL(redirectUrl, rawUrl).toString();
        }
        res.resume();
        return downloadFileFromUrl(redirectUrl, destinationPath, Object.assign({}, options, {
          redirectCount: redirectCount + 1,
          timeoutMs: Math.max(5000, timeoutMs - 5000)
        }))
          .then(resolve)
          .catch(reject);
      }

      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Falha no download (HTTP ${res.statusCode}) de ${parsed.hostname}`));
      }

      const contentLength = Number(res.headers['content-length']);
      if (contentLength && contentLength > maxBytes) {
        res.resume();
        return reject(new Error(`O ficheiro remoto (${(contentLength / 1024 / 1024).toFixed(1)} MB) excede o limite máximo permitido (${(maxBytes / 1024 / 1024).toFixed(1)} MB).`));
      }

      const fileStream = fs.createWriteStream(destinationPath);
      let downloadedBytes = 0;
      let hasError = false;

      res.on('data', (chunk) => {
        downloadedBytes += chunk.length;
        if (downloadedBytes > maxBytes) {
          hasError = true;
          req.destroy();
          fileStream.destroy();
          try { if (fs.existsSync(destinationPath)) fs.unlinkSync(destinationPath); } catch {}
          return reject(new Error(`O download ultrapassou o limite de ${(maxBytes / 1024 / 1024).toFixed(1)} MB.`));
        }
      });

      res.pipe(fileStream);

      fileStream.on('finish', () => {
        if (!hasError) {
          fileStream.close(() => resolve({ path: destinationPath, bytes: downloadedBytes }));
        }
      });

      fileStream.on('error', (err) => {
        hasError = true;
        try { if (fs.existsSync(destinationPath)) fs.unlinkSync(destinationPath); } catch {}
        reject(new Error(`Erro ao gravar ficheiro no disco: ${err.message}`));
      });
    });

    req.on('timeout', () => {
      req.destroy();
      try { if (fs.existsSync(destinationPath)) fs.unlinkSync(destinationPath); } catch {}
      reject(new Error(`Timeout de transferência (${Math.round(timeoutMs / 1000)}s).`));
    });

    req.on('error', (err) => {
      try { if (fs.existsSync(destinationPath)) fs.unlinkSync(destinationPath); } catch {}
      reject(new Error(`Erro de rede no download: ${err.message}`));
    });
  });
}


/**
 * Garante que um arquivo de vídeo é 100% compatível com reprodução nativa no WhatsApp
 * (H.264 baseline/main, yuv420p, áudio AAC, moov atom no início via +faststart e dimensões pares).
 * Evita que o WhatsApp Web lance "Evaluation failed: t" e previne envios em modo documento.
 */
async function ensureWhatsAppCompatibleVideo(inputPath, ffmpegPath, ffprobePath, spawnProcessFn) {
  if (!fs.existsSync(inputPath)) return inputPath;
  const ext = path.extname(inputPath);
  const outputPath = inputPath.slice(0, -ext.length || undefined) + '_wa.mp4';

  let isStandardH264 = false;
  let isStandardAacOrNoAudio = false;

  // 1. Inspecionar streams com ffprobe
  if (ffprobePath && spawnProcessFn) {
    try {
      const probeRes = await spawnProcessFn(ffprobePath, [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=codec_name,pix_fmt',
        '-of', 'csv=p=0',
        inputPath
      ], { timeoutMs: 12000 });

      const vInfo = (probeRes.stdout || '').trim().toLowerCase();
      if (vInfo.includes('h264') && (vInfo.includes('yuv420p') || vInfo.includes('yuvj420p'))) {
        isStandardH264 = true;
      }

      const audioProbe = await spawnProcessFn(ffprobePath, [
        '-v', 'error',
        '-select_streams', 'a:0',
        '-show_entries', 'stream=codec_name',
        '-of', 'csv=p=0',
        inputPath
      ], { timeoutMs: 12000 });

      const aInfo = (audioProbe.stdout || '').trim().toLowerCase();
      if (!aInfo || aInfo.includes('aac') || aInfo.includes('mp4a')) {
        isStandardAacOrNoAudio = true;
      }
    } catch (probeErr) {
      console.warn('[WA COMPAT] ffprobe falhou na inspeção prévia:', probeErr.message);
    }
  }

  // 2. Remux ou transcode
  try {
    let ffmpegArgs = [];
    if (isStandardH264 && isStandardAacOrNoAudio && ext.toLowerCase() === '.mp4') {
      // Já é H.264 + AAC: remux ultrarrápido (0.1s) com +faststart
      ffmpegArgs = [
        '-y',
        '-threads', '2',
        '-i', inputPath,
        '-c', 'copy',
        '-movflags', '+faststart',
        outputPath
      ];
    } else {
      // Codec diferente (ex: AV1, VP9, HEVC) ou formato não-MP4: transcodificação ultrarrápida (preset ultrafast)
      console.log(`[WA COMPAT] A conformar vídeo para padrão nativo WhatsApp (H.264/AAC/faststart): ${path.basename(inputPath)}`);
      ffmpegArgs = [
        '-y',
        '-threads', '2',
        '-i', inputPath,
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-profile:v', 'main',
        '-preset', 'ultrafast',
        '-crf', '23',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        outputPath
      ];
    }

    await spawnProcessFn(ffmpegPath, ffmpegArgs, { timeoutMs: 45000 });
    if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1000) {
      try { fs.unlinkSync(inputPath); } catch {}
      return outputPath;
    }
  } catch (err) {
    console.warn('[WA COMPAT] Falha na conformação de vídeo:', err.message);
  }

  return inputPath;
}

module.exports = {
  ensureWhatsAppCompatibleVideo,
  isSafeUrl,
  detectFileType,
  fetchJson,
  downloadFileFromUrl
};
