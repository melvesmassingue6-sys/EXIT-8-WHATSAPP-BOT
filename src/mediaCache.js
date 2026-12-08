/**
 * EXIT 8 — Política de Armazenamento Multimídia Epêmero
 * 
 * POLÍTICA: Nenhum arquivo de áudio ou vídeo permanece armazenado em cache no disco.
 * Todos os downloads são exclusivamente temporários e destruídos imediatamente após o envio
 * ou falha.
 */

const fs = require('fs');
const path = require('path');

class MediaCache {
  constructor(options = {}) {
    this.cacheDir = options.cacheDir || path.join(__dirname, '..', 'assets', 'temp', 'cache');
    this._purgeLegacyCache();
  }

  _purgeLegacyCache() {
    try {
      if (fs.existsSync(this.cacheDir)) {
        fs.rmSync(this.cacheDir, { recursive: true, force: true });
        console.log('[MEDIA_CACHE] Diretório de cache permanente removido em conformidade com a política epêmera.');
      }
    } catch (err) {
      console.warn('[MEDIA_CACHE] Aviso ao limpar pasta de cache legada:', err.message);
    }
  }

  get(key) {
    // Política epêmera: não utiliza arquivos em cache
    return null;
  }

  set(key, sourceFilePath, meta = {}, thumbnailPath = null) {
    // Política epêmera: não copia para cache permanente
    return sourceFilePath;
  }

  delete(key) {}

  getStats() {
    return {
      entriesCount: 0,
      totalSizeMb: '0.00',
      maxSizeMb: '0 (Desativado - Modo Epêmero)'
    };
  }
}

const mediaCache = new MediaCache();

module.exports = {
  MediaCache,
  mediaCache
};
