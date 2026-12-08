/**
 * EXIT 8 — Handlers de Mídia (Downloads e FFmpeg)
 * 
 * Integração dos comandos multimédia com o bot WhatsApp e fila de execução:
 * - !play / !musica / !msc (Pesquisa musical com 10 resultados e seleção via !opt)
 * - !opt <1-10> (Seleção do resultado da pesquisa musical)
 * - !lopt <1|2> (Seleção de formato: 1 = MP3 Áudio, 2 = MP4 Vídeo)
 * - !baixar / !download / !d / !b (Central de downloads)
 * - !video / !yt / !insta / !tiktok / !fb
 * - !tovoz / !vn
 * - !tomp3 / !audio
 * - !cortar / !trim
 * - !comprimir / !compress
 * - !sticker / !s / !fig / !f (WebP melhorado com FFmpeg até 750 KB)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
let MessageMedia;
try {
  MessageMedia = require('whatsapp-web.js').MessageMedia;
} catch {
  MessageMedia = class MessageMedia {
    constructor(mimetype, data, filename) {
      this.mimetype = mimetype;
      this.data = data;
      this.filename = filename;
    }
  };
}
const { mediaProcessor } = require('./mediaProcessor');
const { mediaCache } = require('./mediaCache');
const { downloadStateManager, normalizeId } = require('./downloadState');
const { downloadEngine } = require('./downloadEngine');
const soundStickerEngine = require('./soundStickerEngine');
const { createReactionController } = require('./reactionHelper');
const MAX_ANIMATED_STICKER_DURATION_S = mediaProcessor.MAX_ANIMATED_STICKER_DURATION_S || 9.0;
const TOO_LONG_ANIMATED_STICKER_MSG = '❌ Este vídeo é demasiado longo. O EXIT 8 só permite criar stickers animados a partir de vídeos com até 9 segundos. Envia um vídeo mais curto.';
const SOUND_STICKER_MISUSE_MSG = '⚠️ Este conteúdo é um sticker com som. Para o converter, utiliza o comando de criação de stickers sonoros: *!asticker* (ou *!as* / *!afig*).';

const TEMP_DIR = path.join(__dirname, '..', 'assets', 'temp');

const PLATFORM_BADGES = {
  youtube: 'YouTube 🔴',
  instagram: 'Instagram 📸',
  tiktok: 'TikTok 🎵',
  facebook: 'Facebook 🔵',
  twitter: 'Twitter/X 🐦',
  soundcloud: 'SoundCloud 🟠',
  pinterest: 'Pinterest 📌',
  video: 'Social Web 🌐',
  direct: 'Vídeo do WhatsApp 📱'
};

const PLATFORM_TITLES = {
  youtube: 'YOUTUBE DOWNLOADER',
  instagram: 'INSTAGRAM DOWNLOADER',
  tiktok: 'TIKTOK DOWNLOADER',
  facebook: 'FACEBOOK DOWNLOADER',
  video: 'DOWNLOAD DE VÍDEO'
};

function detectMediaUrl(text) {
  if (!text || typeof text !== 'string') return null;
  const urlRegex = /(https?:\/\/[^\s]+)/i;
  const match = text.match(urlRegex);
  if (!match) return null;
  const url = match[0].trim();
  if (/youtube\.com|youtu\.be/i.test(url)) return { url, platform: 'youtube', name: 'YouTube 🔴' };
  if (/instagram\.com|instagr\.am/i.test(url)) return { url, platform: 'instagram', name: 'Instagram 📸' };
  if (/tiktok\.com/i.test(url)) return { url, platform: 'tiktok', name: 'TikTok 🎵' };
  if (/facebook\.com|fb\.watch|fb\.com/i.test(url)) return { url, platform: 'facebook', name: 'Facebook 🔵' };
  if (/twitter\.com|x\.com/i.test(url)) return { url, platform: 'twitter', name: 'Twitter/X 🐦' };
  if (/soundcloud\.com/i.test(url)) return { url, platform: 'soundcloud', name: 'SoundCloud 🟠' };
  if (/pin\.it|pinterest\.com/i.test(url)) return { url, platform: 'pinterest', name: 'Pinterest 📌' };
  return { url, platform: 'video', name: 'Social Web 🌐' };
}

function ensureTempDir() {
  if (!fs.existsSync(TEMP_DIR)) {
    try { fs.mkdirSync(TEMP_DIR, { recursive: true }); } catch {}
  }
}

/**
 * Cria MessageMedia a partir de um arquivo local de forma segura e autossuficiente
 */
function fileToMedia(filePath, mimeType, customFilename) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo não encontrado: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  const sizeMb = stat.size / 1024 / 1024;
  if (sizeMb > 40) {
    throw new Error(`O arquivo (${sizeMb.toFixed(1)} MB) excede o limite seguro para envio no WhatsApp (40 MB).`);
  }
  const data = fs.readFileSync(filePath).toString('base64');
  const filename = customFilename || path.basename(filePath);
  let resolvedMime = mimeType;

  if (!resolvedMime) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.mp3') resolvedMime = 'audio/mpeg';
    else if (ext === '.ogg') resolvedMime = 'audio/ogg; codecs=opus';
    else if (ext === '.mp4') resolvedMime = 'video/mp4';
    else if (ext === '.webp') resolvedMime = 'image/webp';
    else if (ext === '.jpg' || ext === '.jpeg') resolvedMime = 'image/jpeg';
    else if (ext === '.png') resolvedMime = 'image/png';
    else resolvedMime = 'application/octet-stream';
  }

  return new MessageMedia(resolvedMime, data, filename);
}

/**
 * Extrai mídia de mensagem direta ou de mensagem citada (quoted)
 */
async function extractTargetMedia(msg) {
  let target = msg;
  if (!msg.hasMedia && msg.hasQuotedMsg) {
    try {
      const quoted = await msg.getQuotedMessage();
      if (quoted && quoted.hasMedia) {
        target = quoted;
      }
    } catch (err) {
      console.warn('[MEDIA] Falha ao obter mensagem citada:', err.message);
    }
  }

  if (!target.hasMedia) return null;

  const media = await target.downloadMedia();
  if (!media || !media.data) return null;

  ensureTempDir();
  const ext = (media.mimetype.split('/')[1] || 'bin').split(';')[0];
  const tempPath = path.join(TEMP_DIR, `input_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.${ext}`);
  fs.writeFileSync(tempPath, Buffer.from(media.data, 'base64'));

  return {
    rawMedia: media,
    tempPath,
    mimetype: media.mimetype
  };
}

/**
 * Verifica se um utilizador tem tarefas pendentes ativas
 */
function hasPendingChoice(chatId, rawUserId) {
  return downloadStateManager.hasPending(chatId, rawUserId);
}

/**
 * Apresenta o menu de escolha de formato para um link ou arquivo de vídeo (!lopt 1 ou !lopt 2)
 */
async function promptDownloadChoice(msg, target, reply, client, type = 'url', platform = 'video', title = null) {
  const senderId = msg.author || msg.from;
  const chatId = msg.from;

  let displayTitle = title || target;
  let detectedPlatform = platform;

  if (type === 'url') {
    try {
      const meta = await downloadEngine.extractMeta(target);
      if (meta?.title && meta.title !== target) {
        displayTitle = meta.title;
      }
      if (meta?.platform) {
        detectedPlatform = meta.platform;
      }
    } catch {}
  } else if (type === 'video') {
    displayTitle = 'Ficheiro de Vídeo Recebido';
    detectedPlatform = 'direct';
  }

  downloadStateManager.setPendingLink(
    chatId,
    senderId,
    target,
    detectedPlatform,
    displayTitle,
    type === 'video' ? target : null,
    senderId
  );

  const badge = PLATFORM_BADGES[detectedPlatform] || 'Conteúdo Multimédia 🌐';
  const shortTitle = String(displayTitle).substring(0, 80);

  const text = `📥 *LINK IDENTIFICADO!*

🌐 *Origem:* ${badge}
📌 *Conteúdo:* ${shortTitle}

Escolhe o formato pretendido:

🎵 *MP3* — Apenas áudio
🎬 *MP4* — Vídeo completo com áudio

━━━━━━━━━━━━━━━━━━━━
👉 _Para escolher, digita:_
*!lopt 1* — Descarregar MP3
*!lopt 2* — Descarregar MP4

_Ou digita *!lopt cancelar* para anular._`;

  return reply(msg, text);
}

/**
 * 1. COMANDO: !play / !musica / !msc
 * Se for link, apresenta opções de formato com !lopt 1 e !lopt 2.
 * Se for nome, faz pesquisa inteligente com classificação e apresenta 10 resultados com !opt.
 */
async function handlePlayCommand(msg, args, reply, client) {
  const rawQuery = args.join(' ').trim();
  if (!rawQuery) {
    return reply(msg, `🎵 *EXIT 8 | PESQUISA E DOWNLOAD DE MÚSICA*\nUso: *!play <nome da música ou link>*\nExemplo: *!play Coldplay Yellow*\nExemplo: *!play https://youtu.be/...*`);
  }

  const detected = detectMediaUrl(rawQuery);
  if (detected) {
    return promptDownloadChoice(msg, detected.url, reply, client, 'url', detected.platform);
  }

  // Pesquisa musical por nome
  const senderId = msg.author || msg.from;
  const chatId = msg.from;

  try {
    const parsed = downloadEngine.config ? require('./downloadEngine').parseSearchQuery(rawQuery) : { coreQuery: rawQuery };
    await reply(msg, `🔎 *A pesquisar "${parsed.coreQuery}"...*\n_A recolher e ordenar os ${downloadEngine.config?.limits?.maxSearchResults || 5} melhores resultados..._`);

    const results = await downloadEngine.search(rawQuery);
    if (!results || results.length === 0) {
      return reply(msg, `❌ Não foi possível encontrar resultados para *"${rawQuery}"*. Tenta com outros termos ou o nome do artista.`);
    }

    // Salvar pesquisa pendente no estado central
    downloadStateManager.setPendingSearch(chatId, senderId, rawQuery, results, senderId);

    let listText = `🎵 *EXIT 8 — PESQUISA MUSICAL*\n\nResultados para: _"${parsed.coreQuery}"_\n\n`;
    for (const item of results) {
      const dur = item.duration ? ` [${item.duration}]` : '';
      const chan = item.channel ? ` — ${item.channel}` : '';
      listText += `*${item.index}.* ${item.title}${chan}${dur}\n`;
    }

    listText += `\n━━━━━━━━━━━━━━━━━━━━\n` +
      `👉 _Para escolher a faixa pretendida, escreve:_\n` +
      `*!opt 1* até *!opt ${results.length}*\n\n` +
      `_Ou digita *!opt cancelar* para anular._`;

    return reply(msg, listText);
  } catch (err) {
    console.error('[PLAY SEARCH ERROR]:', err);
    return reply(msg, `❌ Ocorreu um erro ao pesquisar: ${err.message}`);
  }
}

/**
 * 2. COMANDO: !opt <1-10>
 * Seleciona o resultado de uma pesquisa musical pendente
 */
async function handleOptCommand(msg, args, reply, client) {
  const senderId = msg.author || msg.from;
  const chatId = msg.from;
  const choiceArg = args[0] ? String(args[0]).trim().toLowerCase() : '';

  if (!choiceArg) {
    const maxOpt = downloadEngine.config?.limits?.maxSearchResults || 5;
    return reply(msg, `ℹ️ *Uso do comando !opt:*\nDigita *!opt <número>* (de 1 a ${maxOpt}) para escolher uma música da pesquisa.\nExemplo: *!opt 1*`);
  }

  if (choiceArg === 'cancelar' || choiceArg === 'cancel' || choiceArg === '0') {
    const cancelled = downloadStateManager.cancelPending(chatId, senderId);
    if (cancelled) {
      return reply(msg, `❌ *Pesquisa cancelada pelo utilizador.*`);
    } else {
      return reply(msg, `ℹ️ Não tens nenhuma pesquisa ativa para cancelar.`);
    }
  }

  const selection = downloadStateManager.selectOption(chatId, senderId, choiceArg);

  if (selection.error === 'NO_PENDING') {
    return reply(msg, `❌ Não tens nenhuma pesquisa musical pendente.\nUsa primeiro *!play <nome da música>* para pesquisar!`);
  }

  if (selection.error === 'ALREADY_SELECTED') {
    const sel = selection.selected;
    return reply(msg, `ℹ️ Já selecionaste a faixa *"${sel?.title || 'Faixa'}"*.\nPara descarregar, utiliza:\n*!lopt 1* — MP3 (Áudio)\n*!lopt 2* — MP4 (Vídeo)`);
  }

  if (selection.error === 'OUT_OF_RANGE') {
    return reply(msg, `❌ Opção inválida. Escolhe um número entre *1* e *${selection.max}* (ex: *!opt 1*).`);
  }

  if (selection.error === 'INVALID_STATE') {
    return reply(msg, `⚠️ Esta tarefa já não aceita seleção de faixa. Usa *!lopt 1* ou *!lopt 2* para escolher o formato, ou faz uma nova busca com *!play*.`);
  }

  const item = selection.item;
  const text = `🎵 *FAIXA SELECIONADA!*\n\n` +
    `🎧 *Título:* ${item.title}\n` +
    `👤 *Artista/Canal:* ${item.channel || 'Oficial'}\n` +
    `⏱️ *Duração:* ${item.duration || 'N/A'}\n` +
    `👁️ *Visualizações:* ${item.views || 'N/A'}\n\n` +
    `Escolhe o formato de download:\n` +
    `🎵 *MP3* — Apenas áudio\n` +
    `🎬 *MP4* — Vídeo completo com áudio\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👉 _Para descarregar, digita:_\n` +
    `*!lopt 1* — Descarregar em MP3\n` +
    `*!lopt 2* — Descarregar em MP4\n\n` +
    `_Ou digita *!lopt cancelar* para anular._`;

  return reply(msg, text);
}

/**
 * 3. COMANDO: !lopt <1|2>
 * Seleciona o formato de download (1 = MP3, 2 = MP4) e inicia o processamento
 */
async function handleLoptCommand(msg, args, reply, client) {
  const senderId = msg.author || msg.from;
  const chatId = msg.from;
  const formatArg = args[0] ? String(args[0]).trim().toLowerCase() : '';

  if (!formatArg) {
    return reply(msg, `ℹ️ *Uso do comando !lopt:*\nUtiliza:\n*!lopt 1* — Descarregar em MP3 (Áudio)\n*!lopt 2* — Descarregar em MP4 (Vídeo)\n*!lopt cancelar* — Cancelar o download`);
  }

  if (formatArg === 'cancelar' || formatArg === 'cancel' || formatArg === '0') {
    const cancelled = downloadStateManager.cancelPending(chatId, senderId);
    if (cancelled) {
      return reply(msg, `❌ *Download cancelado pelo utilizador.*`);
    } else {
      return reply(msg, `ℹ️ Não tens nenhum download pendente para cancelar.`);
    }
  }

  const result = downloadStateManager.selectFormat(chatId, senderId, formatArg);

  if (result.error === 'NO_PENDING') {
    return reply(msg, `❌ Não tens nenhum link ou música pendente para descarregar.\nEnvia primeiro um link ou pesquisa uma música com *!play*!`);
  }

  if (result.error === 'NEEDS_SELECTION') {
    return reply(msg, `⚠️ Tens uma pesquisa musical aberta. Primeiro precisas escolher uma música da lista usando *!opt 1* a *!opt ${result.resultsCount}*.`);
  }

  if (result.error === 'ALREADY_PROCESSING') {
    return reply(msg, `⏳ O teu download já está em processamento no servidor. Por favor, aguarda a entrega.`);
  }

  if (result.error === 'INVALID_FORMAT') {
    return reply(msg, `❌ Opção inválida. Utiliza apenas:\n*!lopt 1* — Para áudio MP3\n*!lopt 2* — Para vídeo MP4`);
  }

  // Notificar posição na fila se já houver downloads em processamento
  if (downloadEngine.queue.isBusy()) {
    const pos = downloadEngine.queue.getQueueLength() + 1;
    await reply(msg, `⏳ *Fila de downloads:* A aguardar vaga de processamento (Posição na fila: *#${pos}*).\nO teu download iniciará assim que o anterior for concluído.`);
  }

  // Enfileirar na fila do downloadEngine garantindo 1 download ativo por vez
  return downloadEngine.queue.enqueue(async () => {
    if (result.format === 'mp3') {
      return executeMp3Download(msg, result, reply, client);
    } else {
      return executeMp4Download(msg, result, reply, client);
    }
  });
}

/**
 * Executa o download de MP3 com validações de arquivo e etapas informativas
 */
async function executeMp3Download(msg, requestData, reply, client) {
  const senderId = msg.author || msg.from;
  const chatId = msg.from;
  const item = requestData.item || {};
  const target = requestData.target;
  const displayTitle = item.title || 'Música';

  let song = null;
  let songSent = false;

  try {
    await reply(msg, `⏳ *Download iniciado...*\n_A extrair e processar áudio MP3 (192 kbps)..._`);

    // Caso seja vídeo enviado diretamente no WhatsApp
    if (requestData.tempPath && fs.existsSync(requestData.tempPath) && !/^https?:\/\//i.test(requestData.target)) {
      await reply(msg, `🔄 *A converter áudio do vídeo recebido via FFmpeg...*`);
      song = await downloadEngine.convertDirectVideoToMp3(requestData.tempPath, displayTitle);
    } else {
      // REGRA CRÍTICA: extrai estritamente da URL solicitada
      song = await downloadEngine.downloadMp3(target, {
        title: displayTitle,
        channel: item.channel || item.author,
        duration: item.duration
      });
    }

    await reply(msg, `🔄 *Ficheiro preparado e validado!*\n_A enviar documento MP3 para o WhatsApp..._`);

    const caption = `╭━━━ 🎵 *EXIT 8 | REPRODUTOR DE MÚSICA* ━━━╮
┃
┃ 🎧 *Faixa:* ${song.title || displayTitle}
┃ 👤 *Artista:* ${song.artist || item.channel || 'Oficial'}
┃ ⏱️ *Duração:* ${song.duration || item.duration || 'N/A'}
┃ 💾 *Tamanho:* ${song.sizeMb} MB
┃ 📦 *Formato:* Documento MP3 (192 kbps)
┃ 📥 *Modo:* Áudio Original Verificado
┃
╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯
⚡ _Ficheiro validado com sucesso._`;

    let cleanArtist = (song.artist && song.artist !== 'EXIT 8 Music' && song.artist !== 'Desconhecido')
      ? song.artist.replace(/[\/\\:*?"<>|]/g, '').trim()
      : '';
    let cleanTitle = (song.title || displayTitle || 'musica').replace(/[\/\\:*?"<>|]/g, '').trim();

    let fullTrackName = cleanTitle;
    if (cleanArtist && !cleanTitle.toLowerCase().includes(cleanArtist.toLowerCase())) {
      fullTrackName = `${cleanArtist} - ${cleanTitle}`;
    }
    fullTrackName = fullTrackName.replace(/\s+/g, ' ').substring(0, 80).trim() || 'musica';
    const documentName = `${fullTrackName}.mp3`;
    const audioMedia = fileToMedia(song.audioPath, 'audio/mpeg', documentName);

    try {
      await client.sendMessage(msg.from, audioMedia, { sendMediaAsDocument: true, caption });
      songSent = true;
    } catch (docErr) {
      console.warn('[PLAY] Erro no envio como documento com legenda, a tentar direto:', docErr.message);
      await client.sendMessage(msg.from, audioMedia, { sendMediaAsDocument: true });
      songSent = true;
    }

    downloadStateManager.markCompleted(chatId, senderId);
  } catch (err) {
    if (songSent) return;
    console.error('[MP3 EXEC ERROR]:', err);
    downloadStateManager.cancelPending(chatId, senderId);
    let reason = err.message || 'Falha desconhecida no processamento';
    if (reason.includes('AUTH_COOKIES_INVALID')) {
      reason = 'Os cookies do YouTube na VPS expiraram/foram rodados e o provedor principal não devolveu a faixa. Atualiza cookies com !cookies salvar.';
    } else if (reason.includes('AUTH_BOT_CHECK') || reason.includes('Sign in to confirm')) {
      reason = 'O YouTube exigiu verificação anti-bot e o provedor HTTP não conseguiu extrair esta faixa.';
    } else if (reason.includes('AUTH_RESTRICTED') || reason.includes('AUTH_AGE_RESTRICTED')) {
      reason = 'Este conteúdo possui restrição de idade/acesso ou é privado e requer cookies autenticados válidos.';
    } else if (reason.includes('MEDIA_UNAVAILABLE')) {
      reason = 'Este vídeo encontra-se indisponível ou foi removido pela plataforma.';
    }
    return reply(msg, `❌ *FALHA NO DOWNLOAD DO ÁUDIO*\nNão foi possível obter "${displayTitle}".\nMotivo: ${reason}`);
  } finally {
    if (song?.uniqueId) {
      downloadEngine.cleanup.cleanupJobFiles(song.uniqueId, [song.audioPath]);
    }
  }
}

/**
 * Executa o download de MP4 com validações e etapas informativas
 */
async function executeMp4Download(msg, requestData, reply, client) {
  const senderId = msg.author || msg.from;
  const chatId = msg.from;
  const item = requestData.item || {};
  const target = requestData.target;
  const displayTitle = item.title || 'Vídeo';

  let video = null;
  let videoSent = false;

  try {
    await reply(msg, `⏳ *Download iniciado...*\n_A transferir e verificar vídeo em formato MP4..._`);

    // Caso seja vídeo enviado diretamente no WhatsApp
    if (requestData.tempPath && fs.existsSync(requestData.tempPath) && !/^https?:\/\//i.test(requestData.target)) {
      video = await downloadEngine.processDirectVideoToMp4(requestData.tempPath);
    } else {
      // REGRA CRÍTICA: extrai estritamente da URL solicitada
      video = await downloadEngine.downloadMp4(target, {
        title: displayTitle,
        channel: item.channel || item.author,
        duration: item.duration
      });
    }

    await reply(msg, `🔄 *Vídeo finalizado e validado!*\n_A enviar para o WhatsApp..._`);

    const caption = `╭━━━ 🎬 *EXIT 8 | DOWNLOAD DE VÍDEO* ━━━╮
┃
┃ 📌 *Título:* ${video.title || displayTitle}
┃ ⏱️ *Duração:* ${video.duration || item.duration || 'N/A'}
┃ 💾 *Tamanho:* ${video.sizeMb} MB
┃ 🌐 *Origem:* ${PLATFORM_BADGES[requestData.platform] || 'Web 🌐'}
┃ 🎞️ *Qualidade:* Alta Resolução (MP4)
┃
╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯
⚡ _Ficheiro verificado com áudio._`;

    await sendVideoWithSafeFallback(client, msg.from, video.videoPath, 'video/mp4', 'video.mp4', caption, '[VIDEO SEND]');
    videoSent = true;

    downloadStateManager.markCompleted(chatId, senderId);
  } catch (err) {
    if (videoSent) return;
    console.error('[MP4 EXEC ERROR]:', err);
    downloadStateManager.cancelPending(chatId, senderId);
    let reason = err.message || 'Falha desconhecida no download';
    if (reason.includes('AUTH_COOKIES_INVALID')) {
      reason = 'Os cookies do YouTube na VPS expiraram/foram rodados e o provedor principal não devolveu o vídeo. Atualiza cookies com !cookies salvar.';
    } else if (reason.includes('AUTH_BOT_CHECK') || reason.includes('Sign in to confirm')) {
      reason = 'O YouTube exigiu verificação anti-bot e o provedor HTTP não conseguiu extrair este vídeo.';
    } else if (reason.includes('AUTH_RESTRICTED') || reason.includes('AUTH_AGE_RESTRICTED')) {
      reason = 'Este vídeo possui restrição de idade/acesso ou é privado e requer cookies autenticados válidos.';
    } else if (reason.includes('MEDIA_UNAVAILABLE')) {
      reason = 'Este vídeo encontra-se indisponível ou foi removido pela plataforma.';
    }
    return reply(msg, `❌ *FALHA NO DOWNLOAD DO VÍDEO*\nNão foi possível obter "${displayTitle}".\nMotivo: ${reason}`);
  } finally {
    if (video?.uniqueId) {
      downloadEngine.cleanup.cleanupJobFiles(video.uniqueId, [video.videoPath]);
    }
  }
}

function isWhatsAppPreviewError(err) {
  const m = String(err?.message || err || "").trim();
  return m === "t" || /Evaluation failed:\s*t\b/i.test(m) || /media-fault/i.test(m);
}

async function transcodeCompatMp4(inputPath) {
  const outPath = path.join(TEMP_DIR, `compat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`);
  const probed = await downloadEngine.validator.probeMedia(inputPath);
  const hasAudio = Boolean((probed?.streams || []).some((s) => s.codec_type === "audio"));
  const args = [
    "-y", "-threads", "2", "-i", inputPath,
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v", "libx264", "-profile:v", "main", "-level", "3.1",
    "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "128k"] : ["-an"]),
    "-movflags", "+faststart",
    outPath
  ];
  await downloadEngine.converter._spawnProcess(downloadEngine.config.ffmpegPath || "ffmpeg", args, { timeoutMs: 45000 });
  if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 2000) {
    throw new Error("Conversão de compatibilidade gerou ficheiro inválido.");
  }
  return outPath;
}

async function sendVideoWithSafeFallback(client, chatId, filePath, mimetype, filename, caption, logPrefix) {
  const media = fileToMedia(filePath, mimetype || "video/mp4", filename || "video.mp4");
  try {
    console.log(`${logPrefix} Etapa envio: a enviar vídeo nativo...`);
    await client.sendMessage(chatId, media, { caption });
    return { sent: true, mode: "video" };
  } catch (sendErr) {
    console.warn(`${logPrefix} Envio nativo com legenda falhou:`, sendErr.message);

    if (isWhatsAppPreviewError(sendErr)) {
      let compatPath = null;
      try {
        console.log(`${logPrefix} A tentar reencodificação H.264 Main yuv420p para pré-visualização...`);
        compatPath = await transcodeCompatMp4(filePath);
        const compatMedia = fileToMedia(compatPath, "video/mp4", filename || "video.mp4");
        await client.sendMessage(chatId, compatMedia, { caption });
        return { sent: true, mode: "video-compat" };
      } catch (compatErr) {
        console.warn(`${logPrefix} Envio após reencodificação falhou:`, compatErr.message);
        if (isWhatsAppPreviewError(compatErr)) {
          console.log(`${logPrefix} Pré-visualização indisponível no WhatsApp Web; a enviar como documento (fallback seguro)...`);
          const docCaption = caption
            ? `${caption}\n\n📄 _Enviado como documento porque o WhatsApp Web falhou ao gerar a pré-visualização._`
            : "📄 _Vídeo enviado como documento (pré-visualização indisponível no WhatsApp Web)._";
          await client.sendMessage(chatId, media, { sendMediaAsDocument: true, caption: docCaption });
          return { sent: true, mode: "document" };
        }
        throw compatErr;
      } finally {
        if (compatPath && fs.existsSync(compatPath)) {
          try { fs.unlinkSync(compatPath); } catch {}
        }
      }
    }

    try {
      await client.sendMessage(chatId, media);
      if (caption) {
        try { await client.sendMessage(chatId, caption); } catch {}
      }
      return { sent: true, mode: "video-nocaption" };
    } catch (noCapErr) {
      console.warn(`${logPrefix} Envio sem legenda falhou:`, noCapErr.message);
      throw sendErr;
    }
  }
}

const DIRECT_SOCIAL_PLATFORMS = ['instagram', 'facebook', 'tiktok'];

/**
 * Download e entrega direta de vídeo para redes sociais (Instagram, Facebook, TikTok)
 * Sem menus de formato, sem pesquisa musical, sem conversões redundantes.
 */
async function handleDirectSocialVideoDownload(msg, url, reply, client, platform = 'video') {
  const badge = PLATFORM_BADGES[platform] || 'Vídeo Web 🌐';

  // Se a fila do motor já estiver ocupada, avisa a posição
  if (downloadEngine.queue.isBusy()) {
    const pos = downloadEngine.queue.getQueueLength() + 1;
    await reply(msg, `⏳ *Fila de downloads:* A aguardar vaga (${badge} - Posição: *#${pos}*)...`);
  } else {
    await reply(msg, `⏳ *A descarregar conteúdo de ${badge}...*\n_A processar e validar para entrega direta..._`);
  }

  return downloadEngine.queue.enqueue(async () => {
    let socialResult = null;
    let anySent = false;
    try {
      socialResult = await downloadEngine.downloadSocial(url, {
        platform,
        title: `${badge}`
      });

      if (!socialResult || !socialResult.items || socialResult.items.length === 0) {
        throw new Error('Nenhum conteúdo multimédia foi obtido da plataforma.');
      }

      const totalItems = socialResult.items.length;
      await reply(msg, `🔄 *${totalItems > 1 ? `Carrossel obtido (${totalItems} itens)!` : 'Conteúdo obtido!'}*\n_A enviar para o WhatsApp..._`);

      for (let i = 0; i < totalItems; i++) {
        const item = socialResult.items[i];
        if (!fs.existsSync(item.path)) continue;

        const stat = fs.statSync(item.path);
        const sizeMb = (stat.size / 1024 / 1024).toFixed(1);

        if (Number(sizeMb) > 40) {
          console.warn(`[DIRECT SEND] Item ${i + 1} excede 40 MB (${sizeMb} MB). Ignorando...`);
          continue;
        }

        const isVideo = Boolean(item.isVideo) || (item.mimetype && item.mimetype.includes('video'));
        const defaultFilename = isVideo ? 'video.mp4' : 'image.jpg';

        let caption = '';
        if (totalItems > 1) {
          caption = `📸 *${PLATFORM_TITLES[platform] || 'INSTAGRAM'}* • Item ${i + 1}/${totalItems} (${sizeMb} MB)`;
        } else {
          caption = `╭━━━ 🎬 *EXIT 8 | ${PLATFORM_TITLES[platform] || 'DOWNLOAD'}* ━━━╮\n` +
            `┃\n` +
            `┃ 📌 *Título:* ${socialResult.title || 'Mídia'}\n` +
            `┃ 💾 *Tamanho:* ${sizeMb} MB\n` +
            `┃ 🌐 *Origem:* ${badge}\n` +
            `┃ ⚡ *Método:* ${socialResult.source || 'Auto'}\n` +
            `┃\n` +
            `╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯`;
        }

        if (isVideo) {
          await sendVideoWithSafeFallback(client, msg.from, item.path, item.mimetype || 'video/mp4', defaultFilename, caption, `[DIRECT SEND - ${platform}]`);
          anySent = true;
        } else {
          const media = fileToMedia(item.path, item.mimetype || 'image/jpeg', defaultFilename);
          try {
            await client.sendMessage(msg.from, media, { caption });
            anySent = true;
          } catch (sendErr) {
            console.warn(`[DIRECT SEND] Envio de imagem com legenda falhou (${platform}):`, sendErr.message);
            try {
              await client.sendMessage(msg.from, media);
              anySent = true;
            } catch (imgErr) {
              await client.sendMessage(msg.from, media, { sendMediaAsDocument: true, caption });
              anySent = true;
            }
          }
        }
      }
    } catch (err) {
      if (anySent) return;
      console.error(`[DIRECT SOCIAL ERROR - ${platform}]:`, err.message);
      let reason = err.message || 'Falha ao descarregar mídia da plataforma.';
      if (err.socialCode === 'SOCIAL_INVALID_URL') {
        reason = 'O link enviado não é válido ou não pertence à plataforma.';
      } else if (err.socialCode === 'SOCIAL_AUTH_REQUIRED') {
        reason = 'Este conteúdo requer login/autenticação na plataforma ou é privado.';
      } else if (err.socialCode === 'SOCIAL_MEDIA_UNAVAILABLE') {
        reason = 'Conteúdo privado, removido ou indisponível.';
      } else if (err.socialCode === 'SOCIAL_FILE_TOO_LARGE') {
        reason = 'O vídeo ultrapassa o limite máximo permitido para envio no WhatsApp.';
      } else if (err.socialCode === 'SOCIAL_DOWNLOAD_TIMEOUT') {
        reason = 'Tempo limite excedido ao obter ou processar o vídeo. Tenta novamente.';
      } else if (err.socialCode === 'SOCIAL_HTTP_ERROR' || err.socialCode === 'SOCIAL_EXTRACTION_FAILED') {
        reason = err.message.replace(/^SOCIAL_[A-Z_]+:\s*/, '') || 'Não foi possível extrair o conteúdo.';
      } else if (reason === 't' || reason.includes('Evaluation failed: t')) {
        reason = 'O WhatsApp Web teve instabilidade ao renderizar a pré-visualização deste vídeo.';
      } else if (reason.includes('empty media response') || reason.includes('login') || reason.includes('authenticate') || reason.includes('checkpoint')) {
        reason = 'Este conteúdo requer login/autenticação na plataforma ou é privado.';
      } else if (reason.includes('Sign in to confirm') || reason.includes('bot')) {
        reason = 'A plataforma ativou verificação de segurança (anti-bot) para este link.';
      } else if (reason.includes('Private video') || reason.includes('This video is private')) {
        reason = 'Este conteúdo é privado ou foi removido pelo autor.';
      }
      return reply(msg, `❌ *FALHA NO DOWNLOAD*\nNão foi possível descarregar o conteúdo de ${badge}.\nMotivo: ${reason}`);
    } finally {
      if (socialResult?.uniqueId && socialResult.items) {
        const paths = socialResult.items.map(it => it.path).filter(Boolean);
        downloadEngine.cleanup.cleanupJobFiles(socialResult.uniqueId, paths);
      }
    }
  });
}

/**
 * 4. COMANDOS DE VÍDEO UNIVERSAIS (!video, !yt, !insta, !tiktok, !fb)
 */
async function handleVideoCommand(msg, args, reply, client, platform = 'video') {
  const urlOrQuery = args.join(' ').trim();
  if (!urlOrQuery) {
    const examples = {
      youtube: '!video <link do YouTube ou nome>',
      instagram: '!insta <link do Reel ou Post>',
      tiktok: '!tiktok <link do vídeo>',
      facebook: '!fb <link do vídeo>'
    };
    return reply(msg, `🎬 *EXIT 8 | DOWNLOAD DE VÍDEO*\nUso: *${examples[platform] || '!video <link>'}*`);
  }

  const detected = detectMediaUrl(urlOrQuery);
  if (detected && DIRECT_SOCIAL_PLATFORMS.includes(detected.platform)) {
    return handleDirectSocialVideoDownload(msg, detected.url, reply, client, detected.platform);
  }
  if (DIRECT_SOCIAL_PLATFORMS.includes(platform) && /^https?:\/\//i.test(urlOrQuery)) {
    return handleDirectSocialVideoDownload(msg, urlOrQuery, reply, client, platform);
  }

  if (detected) {
    return promptDownloadChoice(msg, detected.url, reply, client, 'url', detected.platform);
  }

  // Se for texto/nome, pesquisa 10 resultados para que o utilizador escolha o vídeo exato
  return handlePlayCommand(msg, args, reply, client);
}

/**
 * 5. COMANDO UNIVERSAL DE DOWNLOAD (!baixar / !download / !d / !b)
 */
async function handleDownloadCommand(msg, args, reply, client) {
  const query = args.join(' ').trim();
  const detected = detectMediaUrl(query);

  if (detected && DIRECT_SOCIAL_PLATFORMS.includes(detected.platform)) {
    return handleDirectSocialVideoDownload(msg, detected.url, reply, client, detected.platform);
  }

  if (detected) {
    return promptDownloadChoice(msg, detected.url, reply, client, 'url', detected.platform);
  }

  let extracted = null;
  try {
    extracted = await extractTargetMedia(msg);
  } catch {}

  if (extracted && (extracted.mimetype || '').startsWith('video/')) {
    return promptDownloadChoice(msg, extracted.tempPath, reply, client, 'video', 'direct');
  }

  if (query) {
    return handlePlayCommand(msg, args, reply, client);
  }

  return reply(msg,
    `╭━━━ 📥 *EXIT 8 | CENTRAL DE DOWNLOADS* ━━━╮\n` +
    `┃\n` +
    `┃ O downloader do EXIT 8 suporta as principais redes:\n` +
    `┃ ▫️ YouTube, Instagram, TikTok, Facebook, X/Twitter\n` +
    `┃\n` +
    `┃ 📌 *Como usar:*\n` +
    `┃ 1. *!baixar <link>* — Apresenta opções de MP3 e MP4 via *!lopt*.\n` +
    `┃ 2. *!play <nome>* — Lista até 5 músicas para escolher com *!opt*.\n` +
    `┃ 3. Envia um link diretamente na conversa.\n` +
    `┃ 4. Responde a um vídeo com *!baixar*.\n` +
    `┃\n` +
    `╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯`
  );
}

/**
 * Processamento de vídeo direto enviado ao bot
 */
async function handleDirectVideo(msg, reply, client) {
  let extracted = null;
  try {
    extracted = await extractTargetMedia(msg);
    if (!extracted || !(extracted.mimetype || '').startsWith('video/')) {
      return false;
    }
    await promptDownloadChoice(msg, extracted.tempPath, reply, client, 'video', 'direct');
    return true;
  } catch (err) {
    console.warn('[DIRECT VIDEO]: Erro ao extrair mídia direta:', err.message);
    if (extracted?.tempPath && fs.existsSync(extracted.tempPath)) {
      try { fs.unlinkSync(extracted.tempPath); } catch {}
    }
    return false;
  }
}

/**
 * Tratamento de respostas isoladas (1, 2, 1-10) para retrocompatibilidade
 */
async function handleDownloadChoiceReply(msg, rawText, reply, client) {
  const senderId = msg.author || msg.from;
  const chatId = msg.from;
  const pending = downloadStateManager.getPending(chatId, senderId);
  if (!pending) return false;

  const normalized = String(rawText || '').trim().toLowerCase();

  // Cancelamento
  if (normalized === 'cancelar' || normalized === 'cancel' || normalized === 'anular' || normalized === '0') {
    downloadStateManager.cancelPending(chatId, senderId);
    await reply(msg, '❌ *Download cancelado pelo utilizador.*');
    return true;
  }

  // Se está aguardando escolha de formato (AWAITING_FORMAT)
  if (pending.status === 'AWAITING_FORMAT') {
    if (normalized === '1' || normalized === 'mp3' || normalized === 'audio' || normalized === 'msc') {
      await handleLoptCommand(msg, ['1'], reply, client);
      return true;
    }
    if (normalized === '2' || normalized === 'mp4' || normalized === 'video' || normalized === 'vid') {
      await handleLoptCommand(msg, ['2'], reply, client);
      return true;
    }
  }

  // Se está aguardando escolha de resultado da pesquisa (AWAITING_SELECTION)
  if (pending.status === 'AWAITING_SELECTION') {
    const num = parseInt(normalized, 10);
    if (!isNaN(num) && num >= 1 && num <= pending.results.length) {
      await handleOptCommand(msg, [String(num)], reply, client);
      return true;
    }
  }

  return false;
}

/**
 * 6. COMANDO: !tovoz / !vn
 * Converte áudio ou vídeo citado para nota de voz do WhatsApp (PTT Opus OGG)
 */
async function handleToVoiceCommand(msg, reply, client) {
  const rx = createReactionController(msg);
  rx.start();
  let extracted = null;
  let voicePath = null;
  try {
    extracted = await extractTargetMedia(msg);
    if (!extracted) {
      rx.fail();
      return reply(msg, `🎙️ *EXIT 8 | NOTA DE VOZ*\nResponde a um áudio ou vídeo com *!tovoz* para convertê-lo em nota de voz oficial.`);
    }

    await reply(msg, `⏳ *A converter para nota de voz com FFmpeg...*`);

    voicePath = await mediaProcessor.convertToVoice(extracted.tempPath);
    const voiceMedia = fileToMedia(voicePath, 'audio/ogg; codecs=opus', 'voice.ogg');

    await client.sendMessage(msg.from, voiceMedia, { sendAudioAsVoice: true });
    rx.success();
  } catch (err) {
    rx.fail();
    console.error('[TOVOICE ERROR]:', err);
    return reply(msg, `❌ Falha ao converter para nota de voz: ${err.message}`);
  } finally {
    if (extracted?.tempPath && fs.existsSync(extracted.tempPath)) {
      try { fs.unlinkSync(extracted.tempPath); } catch {}
    }
    if (voicePath && fs.existsSync(voicePath)) {
      try { fs.unlinkSync(voicePath); } catch {}
    }
  }
}

/**
 * 7. COMANDO: !tomp3 / !audio
 * Converte qualquer áudio ou vídeo para MP3 padrão 128k
 */
async function handleToMp3Command(msg, reply, client) {
  const rx = createReactionController(msg);
  rx.start();
  let extracted = null;
  let mp3Path = null;
  try {
    extracted = await extractTargetMedia(msg);
    if (!extracted) {
      rx.fail();
      return reply(msg, `🎵 *EXIT 8 | CONVERSOR MP3*\nResponde a um áudio ou vídeo com *!tomp3* para converter para ficheiro MP3.`);
    }

    await reply(msg, `⏳ *A converter para MP3 com FFmpeg...*`);

    mp3Path = await mediaProcessor.convertToMp3(extracted.tempPath);
    const audioMedia = fileToMedia(mp3Path, 'audio/mpeg', 'audio.mp3');

    await client.sendMessage(msg.from, audioMedia, { sendMediaAsDocument: true });
    rx.success();
  } catch (err) {
    rx.fail();
    console.error('[TOMP3 ERROR]:', err);
    return reply(msg, `❌ Falha ao converter para MP3: ${err.message}`);
  } finally {
    if (extracted?.tempPath && fs.existsSync(extracted.tempPath)) {
      try { fs.unlinkSync(extracted.tempPath); } catch {}
    }
    if (mp3Path && fs.existsSync(mp3Path)) {
      try { fs.unlinkSync(mp3Path); } catch {}
    }
  }
}

/**
 * 8. COMANDO: !cortar / !trim <00:00> <00:15>
 * Corta um trecho exato de áudio ou vídeo citado
 */
async function handleTrimCommand(msg, args, reply, client) {
  const rx = createReactionController(msg);
  rx.start();
  if (args.length < 2) {
    rx.fail();
    return reply(msg, `✂️ *EXIT 8 | CORTE DE MÍDIA*\nUso: Responde a um áudio/vídeo com *!cortar <início> <fim>*\nExemplo: *!cortar 00:10 00:30*`);
  }

  const startTime = args[0];
  const endTime = args[1];

  let extracted = null;
  let trimmedPath = null;
  try {
    extracted = await extractTargetMedia(msg);
    if (!extracted) {
      rx.fail();
      return reply(msg, `❌ Responde a um áudio ou vídeo com *!cortar <início> <fim>*.`);
    }

    await reply(msg, `⏳ *A cortar média (${startTime} até ${endTime}) com FFmpeg...*`);

    trimmedPath = await mediaProcessor.trimMedia(extracted.tempPath, startTime, endTime);
    const mime = (extracted.mimetype || '').startsWith('video/') ? 'video/mp4' : 'audio/mpeg';
    const media = fileToMedia(trimmedPath, mime);

    await client.sendMessage(msg.from, media);
    rx.success();
  } catch (err) {
    rx.fail();
    console.error('[TRIM ERROR]:', err);
    return reply(msg, `❌ Falha ao cortar média: ${err.message}`);
  } finally {
    if (extracted?.tempPath && fs.existsSync(extracted.tempPath)) {
      try { fs.unlinkSync(extracted.tempPath); } catch {}
    }
    if (trimmedPath && fs.existsSync(trimmedPath)) {
      try { fs.unlinkSync(trimmedPath); } catch {}
    }
  }
}

/**
 * 9. COMANDO: !comprimir / !compress
 * Reduz tamanho de vídeo citado para caber no WhatsApp
 */
async function handleCompressCommand(msg, reply, client) {
  const rx = createReactionController(msg);
  rx.start();
  let extracted = null;
  let compPath = null;
  try {
    extracted = await extractTargetMedia(msg);
    if (!extracted || !(extracted.mimetype || '').startsWith('video/')) {
      rx.fail();
      return reply(msg, `🗜️ *EXIT 8 | COMPRESSÃO DE VÍDEO*\nResponde a um vídeo com *!comprimir* para otimizar o tamanho mantendo a qualidade.`);
    }

    await reply(msg, `⏳ *A comprimir vídeo com FFmpeg (H.264 CRF 28)...*`);

    compPath = await mediaProcessor.compressVideo(extracted.tempPath, null, 15);
    const stat = fs.statSync(compPath);
    const sizeMb = (stat.size / 1024 / 1024).toFixed(1);

    const media = fileToMedia(compPath, 'video/mp4', 'comprimido.mp4');
    await client.sendMessage(msg.from, media, {
      caption: `🗜️ *Vídeo comprimido com sucesso!*\n💾 Novo tamanho: *${sizeMb} MB*`
    });
    rx.success();
  } catch (err) {
    rx.fail();
    console.error('[COMPRESS ERROR]:', err);
    return reply(msg, `❌ Falha na compressão do vídeo: ${err.message}`);
  } finally {
    if (extracted?.tempPath && fs.existsSync(extracted.tempPath)) {
      try { fs.unlinkSync(extracted.tempPath); } catch {}
    }
    if (compPath && fs.existsSync(compPath)) {
      try { fs.unlinkSync(compPath); } catch {}
    }
  }
}

/**
 * 10. COMANDO: !sticker / !s / !fig / !f (Stickers Estáticos e Animados via FFmpeg até 750 KB)
 */
function isIncomingSoundStickerMessage(target) {
  if (!target) return false;
  const d = target._data || {};
  if (target.type === 'audio_sticker' || d.type === 'audio_sticker') return true;
  if (d.stickerAudio || d.audioStickerMessage || d.isAudioSticker) return true;
  if (target.type === 'sticker' && Number(target.duration || d.duration || 0) > 0) return true;
  return false;
}

async function resolveStickerTargetMessage(msg) {
  if (msg.hasMedia) return msg;
  if (msg.hasQuotedMsg) {
    try {
      const quoted = await msg.getQuotedMessage();
      if (quoted && quoted.hasMedia) return quoted;
    } catch {}
  }
  return null;
}

async function handleEnhancedSticker(msg, reply, client) {
  const rx = createReactionController(msg);
  rx.start();
  let extracted = null;
  let webpPath = null;
  try {
    const targetMsg = await resolveStickerTargetMessage(msg);
    if (!targetMsg) {
      rx.fail();
      return reply(msg, `📸🎥 *EXIT 8 | CRIADOR DE FIGURINHAS*\nEnvia uma imagem, GIF ou vídeo curto com *!sticker* ou responde a uma mídia com *!s*.`);
    }

    // Detecção imediata de sticker sonoro ou áudio ANTES de descarregar/processar imagem
    if (isIncomingSoundStickerMessage(targetMsg) || targetMsg.type === 'audio' || targetMsg.type === 'ptt') {
      rx.fail();
      return reply(msg, SOUND_STICKER_MISUSE_MSG);
    }

    // Validação imediata de duração pelos metadados quando disponíveis (antes de qualquer processamento)
    const metaDuration = Number(targetMsg?.duration || targetMsg?._data?.duration || 0);
    if ((targetMsg.type === 'video' || targetMsg.type === 'gif') && Number.isFinite(metaDuration) && metaDuration > MAX_ANIMATED_STICKER_DURATION_S) {
      rx.fail();
      return reply(msg, TOO_LONG_ANIMATED_STICKER_MSG);
    }

    extracted = await extractTargetMedia(msg);
    if (!extracted) {
      rx.fail();
      return reply(msg, `📸🎥 *EXIT 8 | CRIADOR DE FIGURINHAS*\nEnvia uma imagem, GIF ou vídeo curto com *!sticker* ou responde a uma mídia com *!s*.`);
    }

    const mime = (extracted.mimetype || '').toLowerCase();
    if (mime.startsWith('audio/')) {
      rx.fail();
      return reply(msg, SOUND_STICKER_MISUSE_MSG);
    }

    const isVideo = mime.startsWith('video/');
    const isGif = mime.includes('gif');
    const isImage = mime.startsWith('image/');
    const isAnimated = isVideo || isGif;

    if (!isVideo && !isImage && !isGif) {
      rx.fail();
      return reply(msg, `❌ Formato não suportado. Envia uma imagem, GIF ou vídeo curto (até 9s).`);
    }

    if (isAnimated) {
      const visProbe = typeof soundStickerEngine.probeVisualMedia === 'function'
        ? await soundStickerEngine.probeVisualMedia(extracted.tempPath)
        : null;

      if (visProbe && visProbe.isStaticVisual && visProbe.hasAudio) {
        rx.fail();
        return reply(msg, SOUND_STICKER_MISUSE_MSG);
      }

      const durationSec = (visProbe && visProbe.videoDuration > 0)
        ? visProbe.videoDuration
        : await mediaProcessor.getMediaDurationSeconds(extracted.tempPath);

      if (durationSec !== null && durationSec > MAX_ANIMATED_STICKER_DURATION_S) {
        rx.fail();
        return reply(msg, TOO_LONG_ANIMATED_STICKER_MSG);
      }
    }

    webpPath = await mediaProcessor.createStickerWebp(extracted.tempPath, isAnimated, MAX_ANIMATED_STICKER_DURATION_S);
    const stickerMedia = fileToMedia(webpPath, 'image/webp', 'sticker.webp');

    try {
      await client.sendMessage(msg.from, stickerMedia, {
        sendMediaAsSticker: true,
        stickerName: 'EXIT 8',
        stickerAuthor: 'EXIT 8 Bot'
      });
    } catch (sendErr) {
      console.warn('[STICKER] Envio primário falhou, a tentar reply direto:', sendErr.message);
      await msg.reply(stickerMedia, undefined, {
        sendMediaAsSticker: true,
        stickerName: 'EXIT 8',
        stickerAuthor: 'EXIT 8 Bot'
      });
    }
    rx.success();
  } catch (err) {
    rx.fail();
    console.error('[STICKER ENHANCED ERROR]:', err);
    return reply(msg, `❌ Falha ao criar figurinha: ${err.message}`);
  } finally {
    if (extracted?.tempPath && fs.existsSync(extracted.tempPath)) {
      try { fs.unlinkSync(extracted.tempPath); } catch {}
    }
    if (webpPath && fs.existsSync(webpPath)) {
      try { fs.unlinkSync(webpPath); } catch {}
    }
  }
}

/**
 * 8. COMANDO DE COOKIES PARA BYPASS DEFINITIVO DO ANTI-BOT DO YOUTUBE
 */
async function handleCookiesCommand(msg, args, reply, client, isAdminFn) {
  const isOwner = typeof isAdminFn === 'function' ? await isAdminFn(msg) : true;
  if (!isOwner) {
    return reply(msg, '⛔ Este comando é exclusivo do dono/administrador do bot.');
  }

  const sub = args[0] ? String(args[0]).toLowerCase() : 'status';
  const cookiePath = downloadEngine.config.cookiesPath;

  if (sub === 'status' || !args[0]) {
    if (fs.existsSync(cookiePath)) {
      const stats = fs.statSync(cookiePath);
      const content = fs.readFileSync(cookiePath, 'utf8');
      const lines = content.split('\n').filter(l => l.trim() && !l.startsWith('#')).length;
      return reply(msg, `🍪 *STATUS DOS COOKIES DO YOUTUBE*\n\n✅ Ficheiro *cookies.txt* ativo!\n📊 Tamanho: ${(stats.size / 1024).toFixed(1)} KB\n🔢 Entradas válidas: ${lines} cookies\n📅 Atualizado: ${stats.mtime.toLocaleString('pt-PT')}\n\n_Todos os downloads do YouTube utilizam esta sessão para contornar verificações anti-bot sem limites._`);
    } else {
      return reply(msg, `🍪 *STATUS DOS COOKIES DO YOUTUBE*\n\n⚠️ Nenhum ficheiro *cookies.txt* ativo na VPS.\n\n_Para adicionar cookies e remover o bloqueio anti-bot em qualquer música:_\n1. No Chrome/Firefox, usa a extensão *"Get cookies.txt LOCALLY"*.\n2. No site *youtube.com*, copia os cookies.\n3. Envia o arquivo cookies.txt na conversa com a legenda *!cookies* ou usa *!cookies salvar <texto>*.`);
    }
  }

  if (sub === 'apagar' || sub === 'delete' || sub === 'remover') {
    if (fs.existsSync(cookiePath)) {
      fs.unlinkSync(cookiePath);
      return reply(msg, '🗑️ *Ficheiro cookies.txt removido com sucesso da VPS.*');
    }
    return reply(msg, 'ℹ️ Não existia nenhum ficheiro cookies.txt para remover.');
  }

  if (sub === 'salvar' || sub === 'save') {
    let cookieContent = '';
    if (msg.hasQuotedMsg) {
      try {
        const quoted = await msg.getQuotedMessage();
        if (quoted.hasMedia) {
          const media = await quoted.downloadMedia();
          if (media && media.data) {
            cookieContent = Buffer.from(media.data, 'base64').toString('utf8');
          }
        } else {
          cookieContent = quoted.body;
        }
      } catch {}
    } else if (msg.hasMedia) {
      try {
        const media = await msg.downloadMedia();
        if (media && media.data) {
          cookieContent = Buffer.from(media.data, 'base64').toString('utf8');
        }
      } catch {}
    } else {
      cookieContent = args.slice(1).join(' ').trim();
    }

    if (!cookieContent || cookieContent.length < 20) {
      return reply(msg, '⚠️ Conteúdo de cookies inválido ou muito curto. Envia o ficheiro cookies.txt ou cola o texto após "!cookies salvar".');
    }

    const cleanCookies = cookieContent.replace(/\r\n/g, '\n');
    fs.writeFileSync(cookiePath, cleanCookies, { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(cookiePath, 0o600); } catch {}
    const lines = cleanCookies.split('\n').filter(l => l.trim() && !l.startsWith('#')).length;
    return reply(msg, `✅ *COOKIES DO YOUTUBE SALVOS COM SUCESSO!*\n\n🍪 ${lines} cookies registados com permissões restritas (0600).\nOs downloads autenticados utilizarão estes cookies quando necessário.`);
  }

  return reply(msg, `🍪 *COMANDOS DE COOKIES:*\n• *!cookies status* — Verifica se os cookies estão ativos.\n• *!cookies salvar <conteúdo>* — Guarda novos cookies na VPS.\n• *!cookies apagar* — Remove os cookies atuais.`);
}

/**
 * 10.1. COMANDO: !asticker / !as / !afig (Sticker Animado com Som de até 7 segundos)
 * Delegado para o motor nativo soundStickerEngine:
 * - Extração simultânea WebP + OGG Opus em processo único FFmpeg.
 * - Injeção EXIF WhatsApp com hash SHA-256 do áudio.
 * - Envio nativo de figurinha com som via WhatsApp Web / fallback automático.
 */
async function handleAstickerCommand(msg, reply, client) {
  return soundStickerEngine.handleAsticker(msg, reply, client);
}

module.exports = {
  handleOptCommand,
  handleLoptCommand,
  handlePlayCommand,
  handleVideoCommand,
  handleDownloadCommand,
  handleCookiesCommand,
  handleDirectVideo,
  promptDownloadChoice,
  handleDownloadChoiceReply,
  hasPendingChoice,
  detectMediaUrl,
  fileToMedia,
  handleToVoiceCommand,
  handleToMp3Command,
  handleTrimCommand,
  handleCompressCommand,
  handleEnhancedSticker,
  handleAstickerCommand,
  executeMp3Download,
  executeMp4Download,
  handleDirectSocialVideoDownload,
  DIRECT_SOCIAL_PLATFORMS
};
