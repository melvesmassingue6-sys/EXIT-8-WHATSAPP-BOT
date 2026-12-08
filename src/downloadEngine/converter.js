/**
 * EXIT 8 — Download Engine Converter
 * Processamento e conversão de mídia com FFmpeg otimizado para a VPS
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const config = require('./config');

class Converter {
  constructor() {
    this.ffmpegPath = config.ffmpegPath;
    this.tempDir = config.tempDir;
  }

  async _spawnProcess(binary, args, options = {}) {
    const timeoutMs = options.timeoutMs || config.timeouts.convert;

    return new Promise((resolve, reject) => {
      let stderr = '';
      let timedOut = false;

      const child = spawn(binary, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe']
      });

      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill('SIGKILL'); } catch {}
        reject(new Error(`Timeout de conversão FFmpeg excedido (${Math.round(timeoutMs / 1000)}s).`));
      }, timeoutMs);

      child.stderr.on('data', d => { stderr += d.toString(); });

      child.on('error', err => {
        clearTimeout(timer);
        if (!timedOut) reject(new Error(`Falha ao executar FFmpeg: ${err.message}`));
      });

      child.on('close', code => {
        clearTimeout(timer);
        if (timedOut) return;

        if (code === 0) {
          resolve(true);
        } else {
          reject(new Error(`FFmpeg falhou (código ${code}): ${stderr.slice(-300)}`));
        }
      });
    });
  }

  /**
   * Converte qualquer áudio/vídeo de entrada para MP3 de alta fidelidade (192 kbps)
   */
  async convertToMp3(inputPath, options = {}) {
    if (!fs.existsSync(inputPath)) {
      throw new Error('Ficheiro de entrada para conversão MP3 não encontrado.');
    }

    const uniqueId = options.uniqueId || `conv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const outputPath = path.join(this.tempDir, `${uniqueId}.mp3`);

    const title = options.title ? String(options.title).replace(/["\\]/g, '') : '';
    const artist = options.artist ? String(options.artist).replace(/["\\]/g, '') : '';

    const args = [
      '-y',
      '-threads', '2',
      '-i', inputPath,
      '-vn', // Descarta vídeo
      '-codec:a', 'libmp3lame',
      '-b:a', '192k',
      '-ar', '44100'
    ];

    if (title) args.push('-metadata', `title=${title}`);
    if (artist) args.push('-metadata', `artist=${artist}`);

    args.push(outputPath);

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: config.timeouts.convert });

    if (!fs.existsSync(outputPath)) {
      throw new Error('Falha ao gerar o ficheiro MP3 final.');
    }

    return outputPath;
  }

  /**
   * Processa o vídeo MP4: preserva formato se adequado ou comprime se exceder limites
   */
  async processMp4(inputPath, options = {}) {
    if (!fs.existsSync(inputPath)) {
      throw new Error('Ficheiro de vídeo de entrada não encontrado.');
    }

    const uniqueId = options.uniqueId || `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const finalMp4 = path.join(this.tempDir, `${uniqueId}_final.mp4`);

    const stat = fs.statSync(inputPath);
    const sizeMb = stat.size / 1024 / 1024;

    // Se já é MP4 e tem tamanho seguro (<= 35 MB), utiliza o ficheiro diretamente sem qualquer conversão ou cópia
    if (inputPath.endsWith('.mp4') && sizeMb <= config.limits.maxMp4SizeMb) {
      return inputPath;
    }

    // Caso precise de remux ou compressão otimizada
    let args = [];
    if (sizeMb > config.limits.compressionTriggerMb) {
      // Compressão inteligente para caber no limite do WhatsApp preservando áudio AAC
      args = [
        '-y',
        '-threads', '2',
        '-i', inputPath,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '27',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        finalMp4
      ];
    } else {
      // Remux rápido sem perda
      args = [
        '-y',
        '-threads', '2',
        '-i', inputPath,
        '-c:v', 'copy',
        '-c:a', 'copy',
        '-movflags', '+faststart',
        finalMp4
      ];
    }

    await this._spawnProcess(this.ffmpegPath, args, { timeoutMs: config.timeouts.convert });

    if (!fs.existsSync(finalMp4)) {
      // Fallback: se o remux falhou, tenta reencodificação básica
      const fallbackArgs = [
        '-y',
        '-i', inputPath,
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-c:a', 'aac',
        finalMp4
      ];
      await this._spawnProcess(this.ffmpegPath, fallbackArgs, { timeoutMs: config.timeouts.convert });
    }

    if (!fs.existsSync(finalMp4)) {
      throw new Error('Falha no processamento do vídeo MP4.');
    }

    return finalMp4;
  }
}

const converter = new Converter();

module.exports = {
  Converter,
  converter
};
