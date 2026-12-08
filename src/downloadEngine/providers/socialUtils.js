/**
 * EXIT 8 — Social Resolvers Utilities (Facebook, Instagram, TikTok)
 * Isolado do motor de YouTube: redirecionamentos, validação, remux/H.264 e erros tipados.
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

const SOCIAL_ERROR_CODES = {
  INVALID_URL: 'SOCIAL_INVALID_URL',
  PREVIEW_FAILED: 'SOCIAL_PREVIEW_FAILED',
  EXTRACTION_FAILED: 'SOCIAL_EXTRACTION_FAILED',
  AUTH_REQUIRED: 'SOCIAL_AUTH_REQUIRED',
  MEDIA_UNAVAILABLE: 'SOCIAL_MEDIA_UNAVAILABLE',
  DOWNLOAD_TIMEOUT: 'SOCIAL_DOWNLOAD_TIMEOUT',
  HTTP_ERROR: 'SOCIAL_HTTP_ERROR',
  INVALID_MEDIA: 'SOCIAL_INVALID_MEDIA',
  FILE_TOO_LARGE: 'SOCIAL_FILE_TOO_LARGE',
  SEND_FAILED: 'SOCIAL_SEND_FAILED'
};

function sanitizeLogText(text) {
  return String(text || '')
    .replace(/(cookie|token|sessionid|authorization|sig|oh|oe)=[^&\s;]+/gi, '$1=[REDACTED]')
    .slice(0, 320);
}

function makeSocialError(code, userMsg) {
  const err = new Error(`${code}: ${userMsg}`);
  err.socialCode = code;
  return err;
}

function validateSocialUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_URL, 'Link inválido fornecido.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_URL, 'Protocolo não suportado. Envia um link http/https.');
  }
  return parsed.toString();
}

async function resolveRedirects(url, options = {}) {
  const timeoutMs = options.timeoutMs || 5000;
  const maxRedirects = options.maxRedirects || 5;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
  };

  try {
    const res = await axios.head(url, {
      maxRedirects,
      timeout: timeoutMs,
      headers,
      validateStatus: (s) => s >= 200 && s < 400
    });
    return res.request?.res?.responseUrl || url;
  } catch {
    try {
      const res = await axios.get(url, {
        maxRedirects,
        timeout: timeoutMs,
        headers,
        responseType: 'stream',
        validateStatus: (s) => s >= 200 && s < 400
      });
      const finalUrl = res.request?.res?.responseUrl || url;
      if (res.data && typeof res.data.destroy === 'function') {
        res.data.destroy();
      }
      return finalUrl;
    } catch {
      return url;
    }
  }
}

async function fetchCleanJson(url, options = {}) {
  const timeoutMs = options.timeoutMs || 15000;
  const method = options.method || 'GET';
  const res = await axios.request({
    url,
    method,
    data: options.body,
    headers: options.headers || { 'Accept': 'application/json' },
    timeout: timeoutMs,
    validateStatus: () => true
  });

  if (res.status === 401 || res.status === 403) {
    throw makeSocialError(SOCIAL_ERROR_CODES.AUTH_REQUIRED, `API retornou acesso restrito (HTTP ${res.status}).`);
  }
  if (res.status === 404 || res.status === 410) {
    throw makeSocialError(SOCIAL_ERROR_CODES.MEDIA_UNAVAILABLE, `Conteúdo não encontrado na plataforma (HTTP ${res.status}).`);
  }
  if (res.status >= 400) {
    throw makeSocialError(SOCIAL_ERROR_CODES.HTTP_ERROR, `Erro HTTP ${res.status} ao consultar provedor.`);
  }
  if (typeof res.data === 'string') {
    const trimmed = res.data.trim();
    if (/Request Failed With Code 401/i.test(trimmed)) {
      throw makeSocialError(SOCIAL_ERROR_CODES.AUTH_REQUIRED, 'A plataforma recusou acesso anónimo (HTTP 401).');
    }
    try {
      return JSON.parse(trimmed);
    } catch {
      throw makeSocialError(SOCIAL_ERROR_CODES.HTTP_ERROR, `Resposta inesperada do provedor: ${sanitizeLogText(trimmed)}`);
    }
  }
  return res.data;
}

function detectSocialFileType(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(32);
  const bytesRead = fs.readSync(fd, buf, 0, 32, 0);
  fs.closeSync(fd);

  const headStr = buf.subarray(0, bytesRead).toString('utf8').trim().toLowerCase();
  if (headStr.startsWith('<!doctype') || headStr.startsWith('<html') || headStr.startsWith('{"')) {
    return { valid: false, ext: 'txt', mimetype: 'text/plain', isVideo: false };
  }

  if (bytesRead >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    return { valid: true, ext: 'mp4', mimetype: 'video/mp4', isVideo: true };
  }
  if (bytesRead >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { valid: true, ext: 'webm', mimetype: 'video/webm', isVideo: true };
  }
  if (bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, ext: 'jpg', mimetype: 'image/jpeg', isVideo: false };
  }
  if (bytesRead >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { valid: true, ext: 'png', mimetype: 'image/png', isVideo: false };
  }
  if (bytesRead >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { valid: true, ext: 'webp', mimetype: 'image/webp', isVideo: false };
  }

  return { valid: false, ext: 'bin', mimetype: 'application/octet-stream', isVideo: false };
}

async function downloadSocialFile(fileUrl, destPath, options = {}) {
  const timeoutMs = options.timeoutMs || 35000;
  const maxBytes = options.maxBytes || 40 * 1024 * 1024;
  const minBytes = options.minBytes || 4096;

  let response;
  try {
    response = await axios.get(fileUrl, {
      responseType: 'stream',
      timeout: timeoutMs,
      maxRedirects: 5,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': '*/*'
      }
    });
  } catch (err) {
    if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '')) {
      throw makeSocialError(SOCIAL_ERROR_CODES.DOWNLOAD_TIMEOUT, 'Tempo limite excedido ao transferir o ficheiro.');
    }
    const status = err.response?.status;
    if (status === 401 || status === 403) {
      throw makeSocialError(SOCIAL_ERROR_CODES.AUTH_REQUIRED, `Acesso negado ao descarregar mídia (HTTP ${status}).`);
    }
    if (status === 404 || status === 410) {
      throw makeSocialError(SOCIAL_ERROR_CODES.MEDIA_UNAVAILABLE, `Ficheiro de mídia indisponível no servidor (HTTP ${status}).`);
    }
    throw makeSocialError(SOCIAL_ERROR_CODES.HTTP_ERROR, `Falha HTTP ao transferir mídia: ${sanitizeLogText(err.message)}`);
  }

  const ct = String(response.headers['content-type'] || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) {
    response.data?.destroy?.();
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, `Servidor devolveu página/JSON (${ct}) em vez de mídia.`);
  }

  const contentLength = Number(response.headers['content-length'] || 0);
  if (contentLength > maxBytes) {
    response.data?.destroy?.();
    throw makeSocialError(SOCIAL_ERROR_CODES.FILE_TOO_LARGE, `Mídia excede o limite (${(contentLength / 1048576).toFixed(1)} MB).`);
  }

  let downloaded = 0;
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    let settled = false;
    const fail = (e) => {
      if (settled) return;
      settled = true;
      try { response.data.destroy(); } catch {}
      try { out.destroy(); } catch {}
      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
      reject(e);
    };

    response.data.on('data', (chunk) => {
      downloaded += chunk.length;
      if (downloaded > maxBytes) {
        fail(makeSocialError(SOCIAL_ERROR_CODES.FILE_TOO_LARGE, 'Ficheiro excedeu o tamanho máximo permitido durante a descarga.'));
      }
    });
    response.data.on('error', (e) => fail(e));
    out.on('error', (e) => fail(e));
    out.on('finish', () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    response.data.pipe(out);
  });

  if (!fs.existsSync(destPath)) {
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, 'Ficheiro não foi gravado no disco.');
  }
  const actualSize = fs.statSync(destPath).size;
  if (actualSize < minBytes) {
    try { fs.unlinkSync(destPath); } catch {}
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, `Ficheiro descarregado demasiado pequeno ou vazio (${actualSize} bytes).`);
  }

  const detected = detectSocialFileType(destPath);
  if (!detected.valid) {
    try { fs.unlinkSync(destPath); } catch {}
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, `Ficheiro descarregado não é vídeo nem imagem válidos (${detected.mimetype}).`);
  }
  return detected;
}

async function ensureWhatsAppVideo(config, spawnProcess, inputPath, logPrefix) {
  if (!fs.existsSync(inputPath) || fs.statSync(inputPath).size < 1000) {
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, 'Ficheiro de vídeo inexistente ou vazio.');
  }

  let vCodec = '';
  let vPixFmt = '';
  let vProfile = '';
  let vWidth = 0;
  let vHeight = 0;
  let aCodec = '';
  try {
    const { stdout: probeJson } = await execFileAsync(config.ffprobePath || 'ffprobe', [
      '-v', 'quiet', '-print_format', 'json', '-show_streams', inputPath
    ], { timeout: 15000, maxBuffer: 2 * 1024 * 1024 });
    const parsed = JSON.parse(probeJson || '{}');
    const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
    const aStream = (parsed.streams || []).find((s) => s.codec_type === 'audio');
    if (!vStream) {
      throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, 'O ficheiro não contém faixa de vídeo.');
    }
    vCodec = String(vStream.codec_name || '').toLowerCase();
    vPixFmt = String(vStream.pix_fmt || '').toLowerCase();
    vProfile = String(vStream.profile || '');
    vWidth = Number(vStream.width || 0);
    vHeight = Number(vStream.height || 0);
    aCodec = String(aStream?.codec_name || '').toLowerCase();
  } catch (probeErr) {
    if (probeErr.socialCode) throw probeErr;
    console.warn(`${logPrefix} ffprobe falhou, tentando transcodificação padrão: ${sanitizeLogText(probeErr.message)}`);
  }

  const ext = path.extname(inputPath);
  const baseNoExt = ext ? inputPath.slice(0, -ext.length) : inputPath;
  const outPath = `${baseNoExt}_wa.mp4`;

  const oddDims = (vWidth > 0 && vWidth % 2 !== 0) || (vHeight > 0 && vHeight % 2 !== 0);
  const badProfile = /high 10|high 4:2:2|high 4:4:4/i.test(vProfile);
  const needsVideoTranscode = !vCodec || vCodec !== 'h264' || (vPixFmt && vPixFmt !== 'yuv420p') || badProfile || oddDims;
  const needsAudioTranscode = Boolean(aCodec && aCodec !== 'aac');

  if (!needsVideoTranscode && !needsAudioTranscode) {
    try {
      await spawnProcess(config.ffmpegPath || 'ffmpeg', [
        '-y', '-threads', '2', '-i', inputPath, '-c', 'copy', '-movflags', '+faststart', outPath
      ], { timeoutMs: 15000 });
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1000) {
        try { fs.unlinkSync(inputPath); } catch {}
        return outPath;
      }
    } catch (err) {
      console.warn(`${logPrefix} Remux faststart falhou (${sanitizeLogText(err.message)}), tentando transcodificação compatível...`);
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
    }
  }

  const transcodeArgs = [
    '-y', '-threads', '2', '-i', inputPath,
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v', 'libx264', '-profile:v', 'main', '-level', '4.0', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p',
    ...(aCodec ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-movflags', '+faststart',
    outPath
  ];
  await spawnProcess(config.ffmpegPath || 'ffmpeg', transcodeArgs, { timeoutMs: 45000 });
  if (!fs.existsSync(outPath) || fs.statSync(outPath).size <= 1000) {
    throw makeSocialError(SOCIAL_ERROR_CODES.INVALID_MEDIA, 'Falha ao validar/converter o vídeo MP4.');
  }
  try { fs.unlinkSync(inputPath); } catch {}
  return outPath;
}

function createTempCookiesCopy(cookiesPath, tempDir, uniqueId) {
  if (!cookiesPath || !fs.existsSync(cookiesPath)) return null;
  const copyPath = path.join(tempDir, `${uniqueId}_soc_cookies.txt`);
  fs.copyFileSync(cookiesPath, copyPath);
  try { fs.chmodSync(copyPath, 0o600); } catch {}
  return copyPath;
}

function classifySocialErrors(errorsList, platformLabel) {
  const joined = (errorsList || []).join(' | ');
  if (/SOCIAL_INVALID_URL/i.test(joined)) {
    return makeSocialError(SOCIAL_ERROR_CODES.INVALID_URL, `Link de ${platformLabel} inválido.`);
  }
  if (/SOCIAL_FILE_TOO_LARGE/i.test(joined)) {
    return makeSocialError(SOCIAL_ERROR_CODES.FILE_TOO_LARGE, `O vídeo de ${platformLabel} ultrapassa o limite permitido (35 MB).`);
  }
  if (/SOCIAL_AUTH_REQUIRED|login|authenticate|checkpoint|cookies|401|403|restricted/i.test(joined)) {
    return makeSocialError(SOCIAL_ERROR_CODES.AUTH_REQUIRED, `Este conteúdo de ${platformLabel} requer autenticação/login ou é restrito.`);
  }
  if (/SOCIAL_MEDIA_UNAVAILABLE|private|unavailable|removed|not found|deleted|404|410|does not exist/i.test(joined)) {
    return makeSocialError(SOCIAL_ERROR_CODES.MEDIA_UNAVAILABLE, `Conteúdo de ${platformLabel} privado, removido ou indisponível.`);
  }
  if (/SOCIAL_DOWNLOAD_TIMEOUT|timeout|ETIMEDOUT|ECONNABORTED/i.test(joined)) {
    return makeSocialError(SOCIAL_ERROR_CODES.DOWNLOAD_TIMEOUT, `Tempo limite excedido ao obter o conteúdo de ${platformLabel}.`);
  }
  if (/SOCIAL_HTTP_ERROR|status code 4\d\d|status code 5\d\d/i.test(joined)) {
    return makeSocialError(SOCIAL_ERROR_CODES.HTTP_ERROR, `Erro HTTP ao comunicar com ${platformLabel} ou seus provedores.`);
  }
  return makeSocialError(SOCIAL_ERROR_CODES.EXTRACTION_FAILED, `Não foi possível extrair o conteúdo de ${platformLabel}. Verifica se o link é público e válido.`);
}

module.exports = {
  SOCIAL_ERROR_CODES,
  sanitizeLogText,
  makeSocialError,
  validateSocialUrl,
  resolveRedirects,
  fetchCleanJson,
  detectSocialFileType,
  downloadSocialFile,
  ensureWhatsAppVideo,
  createTempCookiesCopy,
  classifySocialErrors
};
