const path = require('path');
/**
 * EXIT 8 — Download Engine (Main Facade)
 * Motor autónomo e inteligente de downloads integrado ao WhatsApp
 * Suporte a YouTube (áudio/vídeo) em cascata multi-provedor (HTTP Tier 1 -> Tier 2 -> Local yt-dlp)
 * Suporte a redes sociais (Instagram com carrossel, TikTok sem marca de água, Facebook sem Puppeteer)
 */

const config = require('./config');
const { searchMusic, parseSearchQuery, formatDuration, rankCandidates, detectVersionCategory } = require('./search');
const { extractor, detectPlatform } = require('./extractor');
const { converter } = require('./converter');
const { validator } = require('./validator');
const { sessionManager } = require('./sessionManager');
const { downloadQueue } = require('./queue');
const { cleanupManager } = require('./cleanup');

class DownloadEngine {
  constructor() {
    this.config = config;
    this.sessionManager = sessionManager;
    this.queue = downloadQueue;
    this.validator = validator;
    this.extractor = extractor;
    this.converter = converter;
    this.cleanup = cleanupManager;

    // Limpeza de órfãos no arranque
    this.cleanup.cleanupOrphanTempFiles();
  }

  /**
   * 1. Pesquisa musical: retorna até 10 faixas reais ordenadas com metadados
   * Executa busca HTTP primária rápida com fallback transparente para yt-dlp
   */
  async search(rawQuery) {
    return await searchMusic(rawQuery, this.config.limits.maxSearchResults);
  }

  /**
   * 2. Extração de metadados para link ou vídeo
   */
  async extractMeta(url) {
    return await this.extractor.extractMetadata(url);
  }

  /**
   * 3. Download e processamento de áudio MP3 (192 kbps)
   * REGRA FUNDAMENTAL: Baixa estritamente a mídia da URL solicitada (sem fallbacks incorretos)
   * Tenta cascata: HTTP fg-senna -> HTTP Cobalt -> Local yt-dlp
   */
  async downloadMp3(targetUrlOrQuery, metadata = {}) {
    const uniqueId = `dmp3_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    let rawAudio = null;
    let finalMp3 = null;

    try {
      rawAudio = await this.extractor.extractAudioStream(targetUrlOrQuery, uniqueId);

      // Se a origem HTTP já entregou MP3 válido dentro dos limites, evita reencodificação desnecessária
      let val = null;
      if (rawAudio.toLowerCase().endsWith('.mp3')) {
        const directCheck = await this.validator.validateMp3(rawAudio);
        if (directCheck.valid && directCheck.codec === 'mp3') {
          const directDest = path.join(this.config.tempDir, `${uniqueId}.mp3`);
          require('fs').renameSync(rawAudio, directDest);
          rawAudio = null;
          finalMp3 = directDest;
          val = directCheck;
        }
      }

      if (!finalMp3) {
        finalMp3 = await this.converter.convertToMp3(rawAudio, {
          uniqueId,
          title: metadata.title,
          artist: metadata.channel || metadata.author
        });
        val = await this.validator.validateMp3(finalMp3);
      }
      if (!val.valid) {
        throw new Error(`Validação do ficheiro MP3 falhou: ${val.reason}`);
      }

      return {
        success: true,
        uniqueId,
        audioPath: finalMp3,
        title: metadata.title || 'Música',
        artist: metadata.channel || metadata.author || 'Oficial',
        duration: metadata.duration || formatDuration(val.duration),
        sizeMb: val.sizeMb
      };
    } catch (err) {
      if (finalMp3) this.cleanup.cleanupJobFiles(uniqueId, [finalMp3]);
      throw err;
    } finally {
      if (rawAudio) this.cleanup.cleanupJobFiles(null, [rawAudio]);
    }
  }

  /**
   * 4. Download e processamento de vídeo MP4 completo com áudio
   */
  async downloadMp4(targetUrlOrQuery, metadata = {}) {
    const uniqueId = `dmp4_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    let rawVideo = null;
    let finalMp4 = null;

    try {
      rawVideo = await this.extractor.extractVideoStream(targetUrlOrQuery, uniqueId);
      finalMp4 = await this.converter.processMp4(rawVideo, { uniqueId });

      const val = await this.validator.validateMp4(finalMp4);
      if (!val.valid) {
        throw new Error(`Validação do vídeo MP4 falhou: ${val.reason}`);
      }

      return {
        success: true,
        uniqueId,
        videoPath: finalMp4,
        title: metadata.title || 'Vídeo',
        author: metadata.channel || metadata.author || 'Oficial',
        duration: metadata.duration || formatDuration(val.duration),
        sizeMb: val.sizeMb,
        hasAudio: val.hasAudio
      };
    } catch (err) {
      if (finalMp4) this.cleanup.cleanupJobFiles(uniqueId, [finalMp4]);
      if (rawVideo && rawVideo !== finalMp4) this.cleanup.cleanupJobFiles(null, [rawVideo]);
      throw err;
    } finally {
      if (rawVideo && rawVideo !== finalMp4) this.cleanup.cleanupJobFiles(null, [rawVideo]);
    }
  }

  /**
   * 5. Download de mídias de redes sociais (Instagram, TikTok, Facebook)
   * Suporte a vídeo único ou carrossel de fotos/vídeos
   */
  async downloadSocial(url, metadata = {}) {
    const platform = metadata.platform || detectPlatform(url);
    const uniqueId = `dsoc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    try {
      const result = await this.extractor.extractSocialContent(url, platform, uniqueId);
      return {
        success: true,
        uniqueId,
        platform,
        isCarousel: Boolean(result.isCarousel),
        items: result.items || [],
        title: result.title || metadata.title || 'Mídia',
        author: result.author || metadata.author || 'Oficial',
        source: result.source
      };
    } catch (err) {
      throw err;
    }
  }

  /**
   * Converte vídeo enviado diretamente no WhatsApp para MP3
   */
  async convertDirectVideoToMp3(tempVideoPath, title = 'Áudio') {
    const uniqueId = `dvm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const finalMp3 = await this.converter.convertToMp3(tempVideoPath, {
      uniqueId,
      title
    });

    const val = await this.validator.validateMp3(finalMp3);
    if (!val.valid) {
      this.cleanup.cleanupJobFiles(uniqueId, [finalMp3]);
      throw new Error(`Validação do áudio extraído falhou: ${val.reason}`);
    }

    return {
      success: true,
      uniqueId,
      audioPath: finalMp3,
      sizeMb: val.sizeMb
    };
  }

  /**
   * Processa vídeo enviado diretamente no WhatsApp para MP4
   */
  async processDirectVideoToMp4(tempVideoPath) {
    const uniqueId = `dvp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const finalMp4 = await this.converter.processMp4(tempVideoPath, { uniqueId });

    const val = await this.validator.validateMp4(finalMp4);
    if (!val.valid) {
      this.cleanup.cleanupJobFiles(uniqueId, [finalMp4]);
      throw new Error(`Validação do vídeo processado falhou: ${val.reason}`);
    }

    return {
      success: true,
      uniqueId,
      videoPath: finalMp4,
      sizeMb: val.sizeMb
    };
  }
}

const downloadEngine = new DownloadEngine();

module.exports = {
  DownloadEngine,
  downloadEngine,
  config,
  searchMusic,
  parseSearchQuery,
  rankCandidates,
  detectVersionCategory,
  extractor,
  detectPlatform,
  converter,
  validator,
  sessionManager,
  downloadQueue,
  cleanupManager
};
