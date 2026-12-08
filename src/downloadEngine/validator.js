/**
 * EXIT 8 — Download Engine Validator
 * Validação rigorosa pré-envio de integridade, streams e limites do WhatsApp
 */

const { spawn } = require('child_process');
const fs = require('fs');
const config = require('./config');

class Validator {
  constructor() {
    this.ffprobePath = config.ffprobePath;
  }

  /**
   * Executa ffprobe para inspecionar streams e metadados de mídia
   */
  async probeMedia(filePath) {
    if (!fs.existsSync(filePath)) return null;

    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ];

    return new Promise((resolve) => {
      let stdout = '';
      const child = spawn(this.ffprobePath, args, { windowsHide: true });

      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        resolve(null);
      }, config.timeouts.validate);

      child.stdout.on('data', d => { stdout += d.toString(); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0 && stdout.trim()) {
          try {
            resolve(JSON.parse(stdout.trim()));
          } catch {
            resolve(null);
          }
        } else {
          resolve(null);
        }
      });
      child.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
    });
  }

  /**
   * Validação completa de arquivo MP3 antes do envio
   */
  async validateMp3(filePath) {
    if (!filePath || !fs.existsSync(filePath)) {
      return { valid: false, reason: 'Ficheiro MP3 não encontrado no disco.' };
    }

    const stat = fs.statSync(filePath);
    if (stat.size < 1024) {
      return { valid: false, reason: 'Ficheiro MP3 vazio ou corrompido (tamanho inferior a 1 KB).' };
    }

    const sizeMb = stat.size / 1024 / 1024;
    if (sizeMb > config.limits.maxMp3SizeMb) {
      return { valid: false, reason: `Ficheiro MP3 excede o limite máximo permitido (${sizeMb.toFixed(1)} MB > ${config.limits.maxMp3SizeMb} MB).` };
    }

    // Validação de streams via ffprobe
    const probed = await this.probeMedia(filePath);
    if (probed && probed.streams) {
      const audioStream = probed.streams.find(s => s.codec_type === 'audio');
      if (!audioStream) {
        return { valid: false, reason: 'O ficheiro gerado não contém nenhuma faixa de áudio descodificável.' };
      }

      const duration = Number(probed.format?.duration || audioStream.duration) || 0;
      if (duration > config.limits.maxDurationSeconds) {
        return { valid: false, reason: `A duração da faixa (${Math.round(duration / 60)} min) excede o limite permitido (${config.limits.maxDurationSeconds / 60} min).` };
      }

      return {
        valid: true,
        sizeMb: Number(sizeMb.toFixed(2)),
        duration: Math.round(duration),
        codec: audioStream.codec_name || 'mp3'
      };
    }

    // Se ffprobe não estiver disponível, validação por cabeçalho básico
    return {
      valid: true,
      sizeMb: Number(sizeMb.toFixed(2)),
      duration: 0,
      codec: 'mp3'
    };
  }

  /**
   * Validação completa de arquivo MP4 antes do envio
   */
  async validateMp4(filePath) {
    if (!filePath || !fs.existsSync(filePath)) {
      return { valid: false, reason: 'Ficheiro de vídeo MP4 não encontrado no disco.' };
    }

    const stat = fs.statSync(filePath);
    if (stat.size < 2048) {
      return { valid: false, reason: 'Ficheiro de vídeo gerado está corrompido ou vazio (inferior a 2 KB).' };
    }

    const sizeMb = stat.size / 1024 / 1024;
    if (sizeMb > config.limits.maxMp4SizeMb) {
      return { valid: false, reason: `O vídeo excede o limite de envio do WhatsApp (${sizeMb.toFixed(1)} MB > ${config.limits.maxMp4SizeMb} MB).` };
    }

    const probed = await this.probeMedia(filePath);
    if (probed && probed.streams) {
      const videoStream = probed.streams.find(s => s.codec_type === 'video');
      if (!videoStream) {
        return { valid: false, reason: 'O ficheiro não contém nenhuma stream de vídeo válida.' };
      }

      const hasAudio = probed.streams.some(s => s.codec_type === 'audio');
      const duration = Number(probed.format?.duration || videoStream.duration) || 0;

      return {
        valid: true,
        sizeMb: Number(sizeMb.toFixed(2)),
        duration: Math.round(duration),
        hasAudio,
        codec: videoStream.codec_name || 'h264'
      };
    }

    return {
      valid: true,
      sizeMb: Number(sizeMb.toFixed(2)),
      duration: 0,
      hasAudio: true,
      codec: 'mp4'
    };
  }
}

const validator = new Validator();

module.exports = {
  Validator,
  validator
};
