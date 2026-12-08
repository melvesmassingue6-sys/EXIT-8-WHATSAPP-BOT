/**
 * EXIT 8 — Download Engine Configuration
 * Configurações, limites e caminhos dos binários
 */

const path = require('path');
const fs = require('fs');

// Binários yt-dlp e ffmpeg
function resolveBinary(name) {
  if (process.platform === 'win32') {
    const localExe = path.join(__dirname, '..', '..', 'bin', `${name}.exe`);
    if (fs.existsSync(localExe)) return localExe;
    return `${name}.exe`;
  }
  const localBin = path.join(__dirname, '..', '..', 'bin', name);
  if (fs.existsSync(localBin)) return localBin;
  return name;
}

const config = {
  // Caminhos de execução
  ytdlpPath: resolveBinary('yt-dlp'),
  ffmpegPath: resolveBinary('ffmpeg'),
  ffprobePath: resolveBinary('ffprobe'),

  // Pastas de trabalho
  tempDir: path.join(__dirname, '..', '..', 'assets', 'temp'),
  dataDir: path.join(__dirname, '..', '..', 'data'),
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'bot.sqlite'),
  cookiesPath: process.env.YTDLP_COOKIES_FILE || process.env.COOKIES_PATH || path.join(__dirname, '..', '..', 'cookies.txt'),

  // Timeouts independentes e configuráveis (ms)
  timeouts: {
    search: 30_000,       // 30 segundos para busca e parsing
    tiooApi: 28_000,
    metadata: 25_000,     // 25 segundos para extração de metadados
    download: 120_000,    // 120 segundos para baixar stream da fonte
    convert: 90_000,      // 90 segundos para codificação FFmpeg
    validate: 15_000,     // 15 segundos para ffprobe e checagens
    send: 60_000,         // 60 segundos para upload WhatsApp
    sessionTtl: 300_000   // 5 minutos (300 segundos) de TTL para sessões pendentes
  },

  // Limites técnicos de conteúdo
  limits: {
    maxSearchResults: 5,        // Apresentar até 5 resultados reais
    maxCandidatePool: 8,        // Analisar pool de 8 candidatos para ordenação ultra-rápida
    maxDurationSeconds: 1200,   // Duração máxima de 20 minutos por faixa/vídeo
    maxMp4SizeMb: 50,           // Limite seguro para envio no WhatsApp
    maxMp3SizeMb: 35,           // Limite de segurança para documento MP3
    compressionTriggerMb: 16    // Se MP4 > 16MB, comprimir para garantir reprodução inline no WhatsApp
  },

  // Concorrência máxima na VPS (1 download ativo por vez)
  maxConcurrentDownloads: 1
};

// Garantir diretório temp
if (!fs.existsSync(config.tempDir)) {
  fs.mkdirSync(config.tempDir, { recursive: true });
}

module.exports = config;
