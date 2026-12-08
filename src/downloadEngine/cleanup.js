/**
 * EXIT 8 — Download Engine Cleanup
 * Gestão segura de arquivos temporários e proteção da VPS
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');

const PROTECTED_EXTENSIONS = ['.sqlite', '.db', '.js', '.json', '.env', '.key', '.png', '.jpg'];
const PROTECTED_PATHS = ['.wwebjs_auth', 'data', 'src', 'node_modules'];

class CleanupManager {
  constructor() {
    this.tempDir = config.tempDir;
  }

  /**
   * Remove arquivos temporários gerados por uma tarefa específica
   */
  cleanupJobFiles(uniqueId, additionalPaths = []) {
    if (!uniqueId && (!additionalPaths || additionalPaths.length === 0)) return;

    const toDelete = new Set();

    if (Array.isArray(additionalPaths)) {
      additionalPaths.filter(Boolean).forEach(p => toDelete.add(p));
    }

    if (uniqueId && fs.existsSync(this.tempDir)) {
      try {
        const files = fs.readdirSync(this.tempDir);
        for (const file of files) {
          if (file.startsWith(uniqueId)) {
            toDelete.add(path.join(this.tempDir, file));
          }
        }
      } catch (err) {
        console.warn('[CLEANUP] Erro ao listar diretório temp:', err.message);
      }
    }

    let deletedCount = 0;
    let freedBytes = 0;

    for (const filePath of toDelete) {
      if (this.isProtected(filePath)) {
        console.warn(`[CLEANUP] ATENÇÃO: Tentativa de apagar ficheiro protegido bloqueada: ${filePath}`);
        continue;
      }

      try {
        if (fs.existsSync(filePath)) {
          const stat = fs.statSync(filePath);
          freedBytes += stat.size;
          fs.unlinkSync(filePath);
          deletedCount++;
        }
      } catch (err) {
        console.warn(`[CLEANUP] Falha ao eliminar ${filePath}:`, err.message);
      }
    }

    if (deletedCount > 0) {
      const mb = (freedBytes / 1024 / 1024).toFixed(2);
      console.log(`[CLEANUP] Removidos ${deletedCount} ficheiro(s) temporário(s) (${mb} MB libertados na VPS).`);
    }
  }

  /**
   * Limpa arquivos órfãos no diretório temp com mais de X tempo (padrão 15 min)
   */
  cleanupOrphanTempFiles(maxAgeMs = 15 * 60 * 1000) {
    if (!fs.existsSync(this.tempDir)) return;

    try {
      const now = Date.now();
      const files = fs.readdirSync(this.tempDir);
      let removed = 0;

      for (const file of files) {
        const fullPath = path.join(this.tempDir, file);
        if (this.isProtected(fullPath)) continue;

        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile() && (now - stat.mtimeMs > maxAgeMs)) {
            fs.unlinkSync(fullPath);
            removed++;
          }
        } catch {}
      }

      if (removed > 0) {
        console.log(`[CLEANUP] Inicialização: ${removed} ficheiro(s) órfão(s) eliminados da pasta temp.`);
      }
    } catch (e) {
      console.warn('[CLEANUP] Erro na limpeza de órfãos:', e.message);
    }
  }

  /**
   * Verifica se o arquivo está protegido e NUNCA deve ser apagado
   */
  isProtected(targetPath) {
    if (!targetPath) return true;
    const resolved = path.resolve(targetPath);

    // Não apagar nada fora de tempDir
    if (!resolved.startsWith(path.resolve(this.tempDir))) {
      return true;
    }

    const base = path.basename(resolved);
    if (base === '.gitkeep' || base === 'README.md') return true;

    for (const prot of PROTECTED_PATHS) {
      if (resolved.includes(prot)) return true;
    }

    return false;
  }
}

const cleanupManager = new CleanupManager();

module.exports = {
  CleanupManager,
  cleanupManager
};
