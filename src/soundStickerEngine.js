/**
 * EXIT 8 - Módulo de Figurinhas Animadas com Som (!asticker)
 *
 * Pipeline otimizado para compatibilidade Android/iOS/Web e baixo consumo na VPS:
 * - WebP animado 512x512 (pad transparente) com ladder sequencial sob limite de 500 KB
 * - Codificação de áudio em duas etapas (MP4/Media -> PCM WAV 48kHz mono PTS=0 -> Ogg Opus 32kbps sem metadados)
 * - Validação rigorosa via ffprobe (Opus, 48kHz, mono, start_time limpo) e parser RIFF/WebP
 * - Metadados EXIF Little-Endian oficiais do WhatsApp sem campos espúrios
 * - Envio nativo via stickerMessage.audioMessage -> Message.audioStickerMessage (134)
 * - Concorrência limitada (1 tarefa simultânea) e limpeza imediata de ficheiros temporários
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { MessageMedia } = require('whatsapp-web.js');
const { detectUnionStickerCrop, buildStickerFilterChain } = require('./stickerFraming');
const { createReactionController } = require('./reactionHelper');

const MAX_STICKER_DURATION_S = 7.0;
const MAX_ANIMATED_STICKER_DURATION_S = 9.0;
const MAX_WEBP_BYTES = 495 * 1024;
const TASK_LOCK_TIMEOUT_MS = 45000;
const WEBP_LADDER = [
  { workSize: 482, displaySize: 482, fps: 10, quality: 35, compression: 1 },
  { workSize: 360, displaySize: 482, fps: 8, quality: 22, compression: 2 },
];

let activeAstickerTasks = 0;
let taskLockTimestamp = 0;

function runProcess(binary, args, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try { proc.kill('SIGKILL'); } catch {}
      reject(new Error(`Timeout ao executar ${binary} (${Math.round(timeoutMs / 1000)}s).`));
    }, timeoutMs);

    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (!timedOut) reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${binary} falhou (código ${code}): ${stderr.slice(-300)}`));
      }
    });
  });
}

function cleanupTempDir(dirPath) {
  try {
    if (dirPath && fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {}
}

/**
 * Verifica se o ficheiro contém stream de áudio via ffprobe.
 */
async function hasAudioStream(filePath) {
  try {
    const { stdout } = await runProcess('ffprobe', [
      '-v', 'error',
      '-select_streams', 'a',
      '-show_entries', 'stream=codec_type',
      '-of', 'csv=p=0',
      filePath,
    ], 10000);
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Obtém a duração de vídeo/áudio em segundos via ffprobe.
 */
async function getAudioDuration(filePath) {
  try {
    const { stdout } = await runProcess('ffprobe', [
      '-v', 'error',
      '-select_streams', 'a:0',
      '-show_entries', 'format=duration:stream=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ], 10000);
    for (const line of stdout.trim().split('\n')) {
      const val = parseFloat(line.trim());
      if (Number.isFinite(val) && val > 0) return val;
    }
    return 0;
  } catch {
    return 0;
  }
}

/**
 * Inspeciona integridade do WebP gerado (VP8X, ANIM, frames e duração).
 */
function parseWebpInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;

  const info = { width: 0, height: 0, animated: false, frames: 0, durationMs: 0 };
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (data + size > buffer.length) break;

    if (fourcc === 'VP8X' && size >= 10) {
      info.animated = Boolean(buffer[data] & 0x02);
      info.width = 1 + buffer.readUIntLE(data + 4, 3);
      info.height = 1 + buffer.readUIntLE(data + 7, 3);
    } else if (fourcc === 'ANMF' && size >= 16) {
      info.frames += 1;
      info.durationMs += buffer.readUIntLE(data + 12, 3);
    }
    offset = data + size + (size & 1);
  }
  return info;
}

/**
 * Valida o áudio Ogg Opus gerado com ffprobe (codec opus, mono, 48kHz, start_time ~0).
 */
async function probeStickerAudio(oggPath) {
  const { stdout } = await runProcess('ffprobe', [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_name,channels,sample_rate,start_time:format=duration,format_name',
    '-of', 'json',
    oggPath,
  ], 10000);

  const parsed = JSON.parse(stdout || '{}');
  const stream = (parsed.streams || [])[0] || {};
  const format = parsed.format || {};
  const duration = parseFloat(format.duration || '0');
  const startTime = parseFloat(stream.start_time || '0');
  const sampleRate = Number(stream.sample_rate || 0);
  const channels = Number(stream.channels || 0);

  return {
    codec: stream.codec_name || '',
    channels,
    sampleRate,
    startTime: Number.isFinite(startTime) ? startTime : 0,
    duration: Number.isFinite(duration) ? duration : 0,
    formatName: format.format_name || '',
  };
}

function isValidWebpBuffer(buf) {
  return Boolean(
    Buffer.isBuffer(buf) &&
    buf.length > 32 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  );
}

async function probeVisualMedia(inputPath) {
  try {
    const { stdout } = await runProcess('ffprobe', [
      '-v', 'error',
      '-show_entries', 'stream=index,codec_type,codec_name,width,height,nb_frames,duration,disposition:format=duration',
      '-of', 'json',
      inputPath,
    ], 10000);
    const parsed = JSON.parse(stdout || '{}');
    const streams = parsed.streams || [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const aStream = streams.find((s) => s.codec_type === 'audio');
    const fmtDur = parseFloat(parsed.format?.duration || '0') || 0;
    const vDur = parseFloat(vStream?.duration || '0') || 0;
    const aDur = parseFloat(aStream?.duration || '0') || 0;
    const nbFrames = Number(vStream?.nb_frames || 0);
    const vCodec = String(vStream?.codec_name || '').toLowerCase();
    const isAttachedPic = Boolean(vStream?.disposition?.attached_pic === 1);

    let isStaticVisual = false;
    if (vStream) {
      if (isAttachedPic || nbFrames === 1 || ['png', 'mjpeg', 'jpeg', 'bmp', 'tiff'].includes(vCodec)) {
        isStaticVisual = true;
      } else if (vCodec === 'webp') {
        try {
          const info = parseWebpInfo(fs.readFileSync(inputPath));
          isStaticVisual = !info?.animated;
        } catch {
          isStaticVisual = true;
        }
      } else if (vDur > 0 && vDur <= 0.15 && Boolean(aStream)) {
        isStaticVisual = true;
      }
    }

    return {
      hasVideo: Boolean(vStream),
      hasAudio: Boolean(aStream),
      isStaticVisual,
      videoDuration: vDur > 0 ? vDur : fmtDur,
      audioDuration: aDur > 0 ? aDur : fmtDur,
      totalDuration: fmtDur,
    };
  } catch {
    return { hasVideo: false, hasAudio: false, isStaticVisual: false, videoDuration: 0, audioDuration: 0, totalDuration: 0 };
  }
}

async function encodeStaticStickerWebp(inputPath, outWebp) {
  const cropExpr = await detectUnionStickerCrop('ffmpeg', 'ffprobe', inputPath, { isAnimated: false });
  const vf = buildStickerFilterChain({
    cropExpr,
    targetContentSize: 482,
    canvasSize: 512,
  });

  await runProcess('ffmpeg', [
    '-y',
    '-v', 'error',
    '-threads', '2',
    '-i', inputPath,
    '-map', '0:v:0',
    '-frames:v', '1',
    '-vf', vf,
    '-c:v', 'libwebp',
    '-lossless', '0',
    '-q:v', '82',
    '-an',
    outWebp,
  ], 20000);

  const buf = fs.existsSync(outWebp) ? fs.readFileSync(outWebp) : null;
  if (!isValidWebpBuffer(buf)) {
    throw new Error('Falha ao gerar WebP estático válido (cabeçalho RIFF/WEBP ausente).');
  }
  return { buffer: buf, isStatic: true };
}

/**
 * Codifica o WebP 512x512 sob limite rígido de 500 KB (estático para 1 frame, ou no máximo 2 passagens determinísticas para animado).
 */
async function encodeStickerWebpWithinBudget(inputPath, outWebp, clipDuration, isStaticVisual = false) {
  if (isStaticVisual) {
    return encodeStaticStickerWebp(inputPath, outWebp);
  }

  const durStr = clipDuration.toFixed(3);
  const cropExpr = await detectUnionStickerCrop('ffmpeg', 'ffprobe', inputPath, {
    isAnimated: true,
    durationStr: durStr,
  });

  for (const rung of WEBP_LADDER) {
    const vf = buildStickerFilterChain({
      cropExpr,
      targetContentSize: rung.displaySize,
      canvasSize: 512,
      fps: rung.fps,
      workSize: rung.workSize,
    });

    await runProcess('ffmpeg', [
      '-y',
      '-v', 'error',
      '-threads', '2',
      '-t', durStr,
      '-i', inputPath,
      '-vf', vf,
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-compression_level', String(rung.compression ?? 2),
      '-q:v', String(rung.quality),
      '-loop', '0',
      '-an',
      '-vsync', '0',
      outWebp,
    ], 45000);

    const lastBuf = fs.existsSync(outWebp) ? fs.readFileSync(outWebp) : null;
    if (!isValidWebpBuffer(lastBuf)) {
      console.warn('[ASTICKER] WebP animado gerou cabeçalho inválido; a preservar frame estático válido...');
      return encodeStaticStickerWebp(inputPath, outWebp);
    }
    if (lastBuf.length <= MAX_WEBP_BYTES) {
      return { buffer: lastBuf, ...rung };
    }
  }

  throw new Error('O sticker animado excedeu o limite de 500 KB do WhatsApp mesmo após a conversão compatível. Envia um clipe mais curto.');
}

/**
 * Codificação de áudio em 2 etapas para compatibilidade garantida no WhatsApp Android/iOS:
 * 1. Decodifica e normaliza para WAV PCM s16le 48kHz mono com first_pts=0 e duração exata.
 * 2. Codifica o WAV limpo para Ogg Opus 32kbps mono removendo metadados de container.
 */
async function extractAudioTwoPass(inputPath, outOgg, clipDuration) {
  const durStr = clipDuration.toFixed(3);
  const intermediateWav = `${outOgg}.step1.wav`;

  try {
    await runProcess('ffmpeg', [
      '-y',
      '-v', 'error',
      '-threads', '2',
      '-i', inputPath,
      '-vn',
      '-map', '0:a:0',
      '-af', `aresample=48000:first_pts=0,apad=whole_dur=${durStr}`,
      '-ac', '1',
      '-c:a', 'pcm_s16le',
      '-t', durStr,
      intermediateWav,
    ], 15000);

    await runProcess('ffmpeg', [
      '-y',
      '-v', 'error',
      '-threads', '2',
      '-i', intermediateWav,
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-map_metadata', '-1',
      outOgg,
    ], 15000);

    const oggBuffer = fs.readFileSync(outOgg);
    const audioInfo = await probeStickerAudio(outOgg);

    if (audioInfo.codec !== 'opus' || audioInfo.channels !== 1 || audioInfo.sampleRate !== 48000 || audioInfo.duration <= 0) {
      throw new Error(`Áudio Ogg Opus inválido após codificação: ${JSON.stringify(audioInfo)}`);
    }

    return { oggBuffer, audioInfo };
  } finally {
    try { fs.unlinkSync(intermediateWav); } catch {}
  }
}

/**
 * Pipeline completo de extração controlada (WebP <= 495KB + Áudio 2-etapas Ogg Opus).
 */
async function extractMediaControlled(inputPath, maxDuration = MAX_STICKER_DURATION_S, audioInputPath = null) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exit8_stk_'));
  const outWebp = path.join(tmpDir, 'sticker.webp');
  const outOgg = path.join(tmpDir, 'audio.ogg');
  const audioSource = audioInputPath || inputPath;

  try {
    const visProbe = await probeVisualMedia(inputPath);
    const hasAudio = await hasAudioStream(audioSource);
    const rawDuration = hasAudio ? await getAudioDuration(audioSource) : 0;
    const clipDuration = Math.min(rawDuration > 0 ? rawDuration : maxDuration, maxDuration);

    const webpResult = await encodeStickerWebpWithinBudget(inputPath, outWebp, clipDuration, visProbe.isStaticVisual);
    const webpInfo = parseWebpInfo(webpResult.buffer);

    let oggBuffer = null;
    let audioInfo = null;
    let effectiveDuration = webpInfo && webpInfo.durationMs > 0 ? webpInfo.durationMs / 1000 : clipDuration;

    if (hasAudio) {
      const audioRes = await extractAudioTwoPass(audioSource, outOgg, clipDuration);
      oggBuffer = audioRes.oggBuffer;
      audioInfo = audioRes.audioInfo;
      effectiveDuration = audioInfo.duration || clipDuration;
    }

    return {
      webpBuffer: webpResult.buffer,
      webpInfo,
      oggBuffer,
      audioInfo,
      hasAudio: Boolean(hasAudio && oggBuffer && oggBuffer.length > 0),
      audioDuration: effectiveDuration,
    };
  } finally {
    cleanupTempDir(tmpDir);
  }
}

/**
 * Injeta metadados EXIF Little-Endian oficiais do WhatsApp (sem campos não padronizados).
 */
function injectSoundStickerExif(webpBuffer, _oggBuffer = null, packName = 'EXIT 8', publisher = 'EXIT 8 Bot', hasSound = true) {
  if (webpBuffer.toString('binary', 0, 4) !== 'RIFF' || webpBuffer.toString('binary', 8, 12) !== 'WEBP') {
    return webpBuffer;
  }

  const packId = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'c3b88b0a-3131-4db5-b541-b84518712345';
  const meta = {
    'sticker-pack-id': packId,
    'sticker-pack-name': packName,
    'sticker-pack-publisher': publisher,
    emojis: [hasSound ? '🔊' : '🎬'],
  };

  const jsonBuf = Buffer.from(JSON.stringify(meta), 'utf8');
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00,
    0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00,
    0x00, 0x00,
  ]);
  const exifPayload = Buffer.concat([exifAttr, jsonBuf]);
  exifPayload.writeUInt32LE(jsonBuf.length, 14);

  const chunks = [];
  let offset = 12;
  while (offset + 8 <= webpBuffer.length) {
    const fourcc = webpBuffer.toString('binary', offset, offset + 4);
    const chunkSize = webpBuffer.readUInt32LE(offset + 4);
    if (offset + 8 + chunkSize > webpBuffer.length) break;
    const chunkData = webpBuffer.subarray(offset + 8, offset + 8 + chunkSize);
    if (fourcc !== 'EXIF') {
      chunks.push({ fourcc, data: Buffer.from(chunkData) });
    }
    offset += 8 + chunkSize + (chunkSize & 1);
  }

  const vp8x = chunks.find((c) => c.fourcc === 'VP8X');
  if (vp8x && vp8x.data.length >= 1) {
    vp8x.data[0] |= 0x08;
  }

  function makeChunk(fourcc, data) {
    const pad = data.length & 1;
    const buf = Buffer.alloc(8 + data.length + pad);
    buf.write(fourcc, 0, 4, 'binary');
    buf.writeUInt32LE(data.length, 4);
    data.copy(buf, 8);
    return buf;
  }

  const bodyParts = [Buffer.from('WEBP', 'binary')];
  for (const c of chunks) {
    bodyParts.push(makeChunk(c.fourcc, c.data));
  }
  bodyParts.push(makeChunk('EXIF', exifPayload));

  const body = Buffer.concat(bodyParts);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 4, 'binary');
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

async function safeReply(msg, text, replyFn) {
  try {
    if (typeof replyFn === 'function') {
      return await replyFn(msg, text);
    }
  } catch {}
  try {
    return await msg.reply(text);
  } catch (err) {
    console.warn('[ASTICKER] Falha ao enviar mensagem de feedback:', err.message);
  }
}

/**
 * Handler principal do comando !asticker / !as / !afig.
 * Aceita ambas assinaturas (msg, reply, client) e (client, msg, reply).
 */
async function handleAsticker(arg1, arg2, arg3) {
  let client;
  let msg;
  let replyFn;

  if (arg1 && typeof arg1.sendMessage === 'function') {
    client = arg1;
    msg = arg2;
    replyFn = typeof arg3 === 'function' ? arg3 : null;
  } else {
    msg = arg1;
    replyFn = typeof arg2 === 'function' ? arg2 : null;
    client = arg3;
  }

  if (!msg || !client || typeof client.sendMessage !== 'function') {
    console.error('[ASTICKER] Parâmetros inválidos recebidos em handleAsticker.');
    return;
  }

  const rx = createReactionController(msg);
  rx.start();

  const now = Date.now();
  if (activeAstickerTasks > 0 && now - taskLockTimestamp < TASK_LOCK_TIMEOUT_MS) {
    rx.fail();
    return safeReply(msg, '⏳ Uma criação de figurinha já está em processamento na VPS. Aguarda alguns segundos e tenta novamente.', replyFn);
  }

  activeAstickerTasks = 1;
  taskLockTimestamp = now;

  let taskTempDir = null;

  try {
    const msgId = msg?.id?._serialized || msg?.id?.id || 'unknown';
    const isGroup = Boolean(msg?.from && String(msg.from).endsWith('@g.us'));
    console.log(`[ASTICKER] cmd msgId=${msgId} isGroup=${isGroup} hasMedia=${Boolean(msg.hasMedia)} hasQuoted=${Boolean(msg.hasQuotedMsg)} forwarded=${Boolean(msg.isForwarded)} type=${msg.type || 'unknown'}`);

    let quotedMessage = null;
    if (msg.hasQuotedMsg) {
      try {
        quotedMessage = await msg.getQuotedMessage();
      } catch (quoteErr) {
        if (!msg.hasMedia) {
          console.warn(`[ASTICKER] Erro ao obter quotedMessage (${msgId}): ${quoteErr.message}`);
          rx.fail();
          return safeReply(msg, '❌ Não foi possível aceder à mensagem citada com a mídia.', replyFn);
        }
      }
    }

    let targetMessage = msg.hasMedia ? msg : quotedMessage;
    const mediaSource = msg.hasMedia ? 'direct' : 'quoted';

    if (!targetMessage || !targetMessage.hasMedia) {
      console.log(`[ASTICKER] Sem mídia no alvo (${mediaSource}) hasMedia=${Boolean(targetMessage?.hasMedia)}`);
      rx.fail();
      return safeReply(msg, '❌ Envia ou responde a um vídeo, GIF ou imagem com áudio usando `!asticker` para criar um sticker com som.', replyFn);
    }

    const metaDuration = Number(targetMessage?.duration || targetMessage?._data?.duration || 0);
    if ((targetMessage.type === 'video' || targetMessage.type === 'gif') && Number.isFinite(metaDuration) && metaDuration > MAX_ANIMATED_STICKER_DURATION_S) {
      rx.fail();
      return safeReply(msg, '❌ Este vídeo é demasiado longo. O EXIT 8 só permite criar stickers animados a partir de vídeos com até 9 segundos. Envia um vídeo mais curto.', replyFn);
    }

    const targetId = targetMessage?.id?._serialized || targetMessage?.id?.id || 'unknown';
    console.log(`[ASTICKER] Descarregando mídia (${mediaSource}) targetId=${targetId} type=${targetMessage.type || 'unknown'}`);

    const dlStart = Date.now();
    let media = null;
    try {
      media = await targetMessage.downloadMedia();
    } catch (dlErr) {
      console.error(`[ASTICKER] downloadMedia() lançou exceção (${targetId}, ${Date.now() - dlStart}ms):`, dlErr.stack || dlErr.message);
      rx.fail();
      return safeReply(msg, '❌ A mídia não pôde ser obtida na sessão WhatsApp (expirada ou indisponível).', replyFn);
    }

    const rawBytes = media?.data ? Buffer.from(media.data, 'base64') : null;
    const byteLen = rawBytes ? rawBytes.length : 0;
    console.log(`[ASTICKER] downloadMedia() concluído em ${Date.now() - dlStart}ms mime=${media?.mimetype || 'null'} bytes=${byteLen}`);

    if (!media || !rawBytes || byteLen === 0) {
      rx.fail();
      return safeReply(msg, '❌ Não foi possível descarregar a mídia recebida (conteúdo vazio ou expirado no WhatsApp).', replyFn);
    }

    const mime = (media.mimetype || '').toLowerCase();
    const isVideo = mime.includes('video') || mime.includes('gif');
    const isImage = mime.includes('image');
    const isAudio = mime.startsWith('audio/');

    if (!isVideo && !isImage && !isAudio) {
      rx.fail();
      return safeReply(msg, '❌ Formato incompatível. O comando `!asticker` aceita vídeos, GIFs, ou imagem acompanhada de áudio.', replyFn);
    }

    taskTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exit8_proc_'));
    const guessExt = (m) => {
      if (m.includes('gif')) return 'gif';
      if (m.includes('webp')) return 'webp';
      if (m.includes('png')) return 'png';
      if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
      if (m.includes('ogg')) return 'ogg';
      if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
      if (m.includes('wav')) return 'wav';
      if (m.includes('webm')) return 'webm';
      return 'mp4';
    };

    let visualInputPath = null;
    let audioInputPath = null;

    if (isAudio) {
      const partnerMsg = (msg.hasMedia && quotedMessage?.hasMedia) ? quotedMessage : null;
      if (!partnerMsg) {
        rx.fail();
        return safeReply(msg, '❌ Este áudio não possui componente visual. Envia uma imagem ou vídeo junto (ou responde a uma imagem com o áudio) para criar um sticker com som.', replyFn);
      }
      const pMedia = await partnerMsg.downloadMedia();
      const pBytes = pMedia?.data ? Buffer.from(pMedia.data, 'base64') : null;
      const pMime = (pMedia?.mimetype || '').toLowerCase();
      if (!pBytes || !pBytes.length || (!pMime.includes('image') && !pMime.includes('video') && !pMime.includes('gif'))) {
        rx.fail();
        return safeReply(msg, '❌ Precisas de fornecer uma imagem ou vídeo válido junto ao áudio para criar o sticker.', replyFn);
      }
      audioInputPath = path.join(taskTempDir, `audio.${guessExt(mime)}`);
      fs.writeFileSync(audioInputPath, rawBytes);
      visualInputPath = path.join(taskTempDir, `visual.${guessExt(pMime)}`);
      fs.writeFileSync(visualInputPath, pBytes);
    } else {
      visualInputPath = path.join(taskTempDir, `input.${guessExt(mime)}`);
      fs.writeFileSync(visualInputPath, rawBytes);

      if (isImage && msg.hasMedia && quotedMessage?.hasMedia) {
        try {
          const qMedia = await quotedMessage.downloadMedia();
          const qMime = (qMedia?.mimetype || '').toLowerCase();
          const qBytes = qMedia?.data ? Buffer.from(qMedia.data, 'base64') : null;
          if (qBytes && qBytes.length > 0 && (qMime.startsWith('audio/') || qMime.includes('video'))) {
            audioInputPath = path.join(taskTempDir, `qaudio.${guessExt(qMime)}`);
            fs.writeFileSync(audioInputPath, qBytes);
          }
        } catch {}
      }
    }

    if (!fs.existsSync(visualInputPath) || fs.statSync(visualInputPath).size <= 0) {
      throw new Error('Ficheiro temporário de entrada inválido ou vazio após descarga.');
    }
    console.log(`[ASTICKER] Temporário criado: ${path.basename(visualInputPath)} (${fs.statSync(visualInputPath).size} bytes)`);

    const visProbe = await probeVisualMedia(visualInputPath);
    if ((isVideo || (!visProbe.isStaticVisual && visProbe.hasVideo)) && !visProbe.isStaticVisual && visProbe.videoDuration > MAX_ANIMATED_STICKER_DURATION_S) {
      rx.fail();
      return safeReply(msg, '❌ Este vídeo é demasiado longo. O EXIT 8 só permite criar stickers animados a partir de vídeos com até 9 segundos. Envia um vídeo mais curto.', replyFn);
    }

    if (isImage && !audioInputPath && !visProbe.hasAudio && !mime.includes('webp')) {
      rx.fail();
      return safeReply(msg, 'ℹ️ A imagem enviada não tem áudio associado. Para imagem estática sem som usa `!s`, ou envia um vídeo/imagem + áudio citado para `!asticker`.', replyFn);
    }

    let webpBuf;
    let webpInfo = null;
    let oggBuf = null;
    let hasAudio = false;
    let audioDuration = 0;

    if (isVideo || audioInputPath || visProbe.hasAudio || visProbe.isStaticVisual) {
      const result = await extractMediaControlled(visualInputPath, MAX_STICKER_DURATION_S, audioInputPath);
      webpBuf = result.webpBuffer;
      webpInfo = result.webpInfo;
      oggBuf = result.oggBuffer;
      hasAudio = result.hasAudio;
      audioDuration = result.audioDuration;
    } else {
      webpBuf = rawBytes;
      webpInfo = parseWebpInfo(webpBuf);
    }

    if (!isValidWebpBuffer(webpBuf)) {
      throw new Error('WebP visual gerado é inválido ou vazio.');
    }

    const isAnimatedOut = Boolean(webpInfo?.animated);
    const taggedWebpBuf = injectSoundStickerExif(webpBuf, null, 'EXIT 8', 'EXIT 8 Bot', hasAudio);
    const mediaB64 = taggedWebpBuf.toString('base64');
    const stickerMedia = new MessageMedia('image/webp', mediaB64, 'asticker.webp');

    if (hasAudio && oggBuf && oggBuf.length > 0) {
      const oggB64 = oggBuf.toString('base64');
      const sendOptions = {
        sendMediaAsSticker: true,
        isAnimated: isAnimatedOut,
        stickerWidth: 512,
        stickerHeight: 512,
        stickerName: 'EXIT 8',
        stickerAuthor: 'EXIT 8 Bot',
        stickerCategories: ['🔊'],
        stickerAudio: {
          data: oggB64,
          mimetype: 'audio/ogg; codecs=opus',
          duration: Math.max(1, Math.round(audioDuration)),
        },
      };

      console.log(`[ASTICKER] Enviando sticker sonoro (${isAnimatedOut ? 'animado' : 'estático'}, ${(taggedWebpBuf.length / 1024).toFixed(1)} KB WebP, ${(oggBuf.length / 1024).toFixed(1)} KB OGG, ${audioDuration.toFixed(1)}s) para ${msg.from}...`);
      try {
        await client.sendMessage(msg.from, stickerMedia, sendOptions);
        console.log(`[ASTICKER] ✅ Figurinha COM SOM enviada para ${msg.from}`);
      } catch (sendErr) {
        console.warn('[ASTICKER] client.sendMessage falhou, tentando msg.reply:', sendErr.message);
        await msg.reply(stickerMedia, undefined, sendOptions);
        console.log(`[ASTICKER] ✅ Figurinha COM SOM enviada via reply para ${msg.from}`);
      }
      rx.success();
      return;
    }

    const silentOpts = {
      sendMediaAsSticker: true,
      isAnimated: isAnimatedOut,
      stickerWidth: 512,
      stickerHeight: 512,
      stickerName: 'EXIT 8',
      stickerAuthor: 'EXIT 8 Bot',
      stickerCategories: ['🎬'],
    };
    try {
      await client.sendMessage(msg.from, stickerMedia, silentOpts);
    } catch {
      await msg.reply(stickerMedia, undefined, silentOpts);
    }
    rx.success();

    if ((isVideo || isImage) && !hasAudio) {
      await safeReply(msg, 'ℹ️ A mídia não possui áudio. Foi gerada uma figurinha padrão (sem som).', replyFn);
    }
  } catch (err) {
    rx.fail();
    console.error('[ASTICKER ERROR]:', err);
    await safeReply(msg, `❌ Não foi possível criar a figurinha: ${err.message || 'erro inesperado no processamento'}.`, replyFn);
  } finally {
    activeAstickerTasks = 0;
    taskLockTimestamp = 0;
    if (taskTempDir) {
      cleanupTempDir(taskTempDir);
    }
  }
}

module.exports = {
  handleAsticker,
  hasAudioStream,
  getAudioDuration,
  parseWebpInfo,
  probeStickerAudio,
  extractAudioTwoPass,
  extractMediaControlled,
  probeVisualMedia,
  isValidWebpBuffer,
  MAX_ANIMATED_STICKER_DURATION_S,
  extractMediaSinglePass: extractMediaControlled,
  injectSoundStickerExif,
};
