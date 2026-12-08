/**
 * EXIT 8 — Download Engine Session Manager
 * Gestor central de sessões com persistência em SQLite e cache em memória
 */

const fs = require('fs');
let Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  Database = null;
}
const config = require('./config');
const { cleanupManager } = require('./cleanup');

function normalizeId(id) {
  if (!id) return '';
  return String(id).replace(/\D/g, '');
}

function makeKey(chatId, userId) {
  return `${String(chatId).trim()}:${normalizeId(userId)}`;
}

class SessionManager {
  constructor() {
    this.memorySessions = new Map();
    this.db = null;
    this.initDatabase();

    // Limpeza periódica em memória a cada 60s
    this._cleanupInterval = setInterval(() => {
      this.cleanupExpired();
    }, 60_000);
    if (this._cleanupInterval.unref) {
      this._cleanupInterval.unref();
    }
  }

  initDatabase() {
    if (!Database) {
      return;
    }
    try {
      this.db = new Database(config.dbPath);
      this.db.pragma('journal_mode = WAL');
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS download_sessions (
          id TEXT PRIMARY KEY,
          chat_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          type TEXT NOT NULL,
          status TEXT NOT NULL,
          query TEXT,
          original_url TEXT,
          platform TEXT,
          selected_format TEXT,
          results_json TEXT,
          selected_item_json TEXT,
          temp_path TEXT,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ds_chat_user ON download_sessions(chat_id, user_id);
      `);

      // Limpar tarefas órfãs de sessões anteriores no arranque
      const now = Date.now();
      const stmt = this.db.prepare(`
        UPDATE download_sessions 
        SET status = 'FAILED' 
        WHERE status IN ('DOWNLOADING', 'CONVERTING', 'VALIDATING', 'SENDING')
      `);
      stmt.run();

      const expiredClean = this.db.prepare(`
        DELETE FROM download_sessions WHERE expires_at < ? OR status IN ('COMPLETED', 'CANCELLED', 'FAILED')
      `);
      expiredClean.run(now);
    } catch (err) {
      console.warn('[SESSION DB] Aviso ao inicializar tabela SQLite de sessões:', err.message);
    }
  }

  /**
   * Cria sessão pendente para pesquisa musical (até 10 resultados)
   */
  createSearchSession(chatId, userId, query, results, rawUser = null) {
    this.cleanupExpired();
    const normUser = normalizeId(userId);
    const key = makeKey(chatId, normUser);

    const prev = this.memorySessions.get(key);
    if (prev?.tempPath && fs.existsSync(prev.tempPath)) {
      cleanupManager.cleanupJobFiles(null, [prev.tempPath]);
    }

    const sessionId = `ds_srch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = Date.now();
    const expiresAt = now + config.timeouts.sessionTtl;

    const sessionObj = {
      id: sessionId,
      chatId: String(chatId),
      userId: normUser,
      rawUser: rawUser || userId,
      type: 'SEARCH',
      status: 'AWAITING_SELECTION',
      query: String(query || '').trim(),
      originalUrl: null,
      platform: 'youtube',
      format: null,
      results: Array.isArray(results) ? results.slice(0, config.limits.maxSearchResults) : [],
      selectedItem: null,
      tempPath: null,
      createdAt: now,
      expiresAt: expiresAt
    };

    this.memorySessions.set(key, sessionObj);

    if (this.db) {
      try {
        const stmt = this.db.prepare(`
          INSERT OR REPLACE INTO download_sessions 
          (id, chat_id, user_id, type, status, query, original_url, platform, results_json, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        stmt.run(
          sessionId,
          String(chatId),
          normUser,
          'SEARCH',
          'AWAITING_SELECTION',
          sessionObj.query,
          null,
          'youtube',
          JSON.stringify(sessionObj.results),
          now,
          expiresAt
        );
      } catch (e) {
        console.warn('[SESSION DB] Erro ao persistir sessão:', e.message);
      }
    }

    return sessionObj;
  }

  /**
   * Cria sessão pendente para link externo ou vídeo direto enviado no WhatsApp
   */
  createLinkSession(chatId, userId, urlOrPath, platform = 'video', title = null, tempPath = null, rawUser = null) {
    this.cleanupExpired();
    const normUser = normalizeId(userId);
    const key = makeKey(chatId, normUser);

    const prev = this.memorySessions.get(key);
    if (prev?.tempPath && fs.existsSync(prev.tempPath) && prev.tempPath !== tempPath) {
      cleanupManager.cleanupJobFiles(null, [prev.tempPath]);
    }

    const sessionId = `ds_link_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = Date.now();
    const expiresAt = now + config.timeouts.sessionTtl;

    const isLocalFile = tempPath || (urlOrPath && !/^https?:\/\//i.test(urlOrPath));
    const cleanTempPath = tempPath || (isLocalFile ? urlOrPath : null);

    const sessionObj = {
      id: sessionId,
      chatId: String(chatId),
      userId: normUser,
      rawUser: rawUser || userId,
      type: isLocalFile ? 'DIRECT_VIDEO' : 'LINK',
      status: 'AWAITING_FORMAT',
      query: null,
      originalUrl: isLocalFile ? null : urlOrPath,
      platform: platform || 'video',
      format: null,
      results: [],
      selectedItem: {
        title: title || (isLocalFile ? 'Vídeo Enviado' : urlOrPath),
        url: isLocalFile ? null : urlOrPath,
        platform: platform || 'video'
      },
      tempPath: cleanTempPath,
      createdAt: now,
      expiresAt: expiresAt
    };

    this.memorySessions.set(key, sessionObj);

    if (this.db) {
      try {
        const stmt = this.db.prepare(`
          INSERT OR REPLACE INTO download_sessions 
          (id, chat_id, user_id, type, status, query, original_url, platform, selected_item_json, temp_path, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        stmt.run(
          sessionId,
          String(chatId),
          normUser,
          sessionObj.type,
          'AWAITING_FORMAT',
          null,
          sessionObj.originalUrl,
          sessionObj.platform,
          JSON.stringify(sessionObj.selectedItem),
          cleanTempPath,
          now,
          expiresAt
        );
      } catch (e) {
        console.warn('[SESSION DB] Erro ao persistir sessão de link:', e.message);
      }
    }

    return sessionObj;
  }

  /**
   * Obtém sessão ativa de um utilizador na conversa
   */
  getSession(chatId, userId) {
    const key = makeKey(chatId, userId);
    let session = this.memorySessions.get(key);

    if (session) {
      if (Date.now() > session.expiresAt) {
        this.cancelSession(chatId, userId);
        return null;
      }
      return session;
    }

    // Tentar restaurar do SQLite se reiniciou recentemente
    if (this.db) {
      try {
        const stmt = this.db.prepare(`
          SELECT * FROM download_sessions 
          WHERE chat_id = ? AND user_id = ? AND expires_at > ? AND status NOT IN ('COMPLETED', 'FAILED', 'CANCELLED')
          ORDER BY created_at DESC LIMIT 1
        `);
        const row = stmt.get(String(chatId), normalizeId(userId), Date.now());
        if (row) {
          session = {
            id: row.id,
            chatId: row.chat_id,
            userId: row.user_id,
            type: row.type,
            status: row.status,
            query: row.query,
            originalUrl: row.original_url,
            platform: row.platform,
            format: row.selected_format,
            results: row.results_json ? JSON.parse(row.results_json) : [],
            selectedItem: row.selected_item_json ? JSON.parse(row.selected_item_json) : null,
            tempPath: row.temp_path,
            createdAt: row.created_at,
            expiresAt: row.expires_at
          };
          this.memorySessions.set(key, session);
          return session;
        }
      } catch (err) {
        console.warn('[SESSION DB] Erro ao restaurar sessão:', err.message);
      }
    }

    return null;
  }

  hasSession(chatId, userId) {
    return Boolean(this.getSession(chatId, userId));
  }

  /**
   * Comando !opt <1-10>: seleciona faixa da pesquisa pendente
   * Não executa nova pesquisa, preserva URL e ID originais exatos
   */
  selectOption(chatId, userId, optionNum) {
    const session = this.getSession(chatId, userId);
    if (!session) return { error: 'NO_PENDING' };

    if (session.status !== 'AWAITING_SELECTION' || session.type !== 'SEARCH') {
      if (session.status === 'AWAITING_FORMAT' || session.status === 'SELECTED') {
        return { error: 'ALREADY_SELECTED', selected: session.selectedItem };
      }
      return { error: 'INVALID_STATE' };
    }

    const num = parseInt(optionNum, 10);
    if (isNaN(num) || num < 1 || num > session.results.length) {
      return { error: 'OUT_OF_RANGE', max: session.results.length };
    }

    const chosen = session.results[num - 1];
    session.selectedItem = chosen;
    session.originalUrl = chosen.url;
    session.platform = 'youtube';
    session.status = 'AWAITING_FORMAT';
    session.expiresAt = Date.now() + config.timeouts.sessionTtl;

    if (this.db) {
      try {
        const stmt = this.db.prepare(`
          UPDATE download_sessions 
          SET status = 'AWAITING_FORMAT', original_url = ?, selected_item_json = ?, expires_at = ?
          WHERE id = ?
        `);
        stmt.run(chosen.url, JSON.stringify(chosen), session.expiresAt, session.id);
      } catch {}
    }

    return { success: true, item: chosen };
  }

  /**
   * Comando !lopt <1|2>: seleciona formato de download (1 = MP3, 2 = MP4)
   */
  selectFormat(chatId, userId, formatChoice) {
    const session = this.getSession(chatId, userId);
    if (!session) return { error: 'NO_PENDING' };

    if (session.status === 'AWAITING_SELECTION') {
      return { error: 'NEEDS_SELECTION', resultsCount: session.results.length };
    }

    if (['DOWNLOADING', 'CONVERTING', 'VALIDATING', 'SENDING'].includes(session.status)) {
      return { error: 'ALREADY_PROCESSING' };
    }

    const choice = String(formatChoice).trim().toLowerCase();
    let format = null;
    if (choice === '1' || choice === 'mp3' || choice === 'audio') {
      format = 'mp3';
    } else if (choice === '2' || choice === 'mp4' || choice === 'video') {
      format = 'mp4';
    } else {
      return { error: 'INVALID_FORMAT' };
    }

    session.format = format;
    session.status = 'DOWNLOADING';
    session.expiresAt = Date.now() + config.timeouts.sessionTtl;

    if (this.db) {
      try {
        const stmt = this.db.prepare(`
          UPDATE download_sessions 
          SET status = 'DOWNLOADING', selected_format = ?, expires_at = ?
          WHERE id = ?
        `);
        stmt.run(format, session.expiresAt, session.id);
      } catch {}
    }

    return {
      success: true,
      sessionId: session.id,
      format,
      target: session.originalUrl || session.tempPath,
      platform: session.platform,
      tempPath: session.tempPath,
      item: session.selectedItem
    };
  }

  updateStatus(chatId, userId, newStatus, extra = {}) {
    const session = this.getSession(chatId, userId);
    if (!session) return;

    session.status = newStatus;
    if (this.db) {
      try {
        const stmt = this.db.prepare(`UPDATE download_sessions SET status = ? WHERE id = ?`);
        stmt.run(newStatus, session.id);
      } catch {}
    }
  }

  completeSession(chatId, userId) {
    const key = makeKey(chatId, userId);
    const session = this.memorySessions.get(key);
    if (session) {
      if (session.tempPath && fs.existsSync(session.tempPath)) {
        cleanupManager.cleanupJobFiles(null, [session.tempPath]);
      }
      this.memorySessions.delete(key);

      if (this.db) {
        try {
          const stmt = this.db.prepare(`UPDATE download_sessions SET status = 'COMPLETED' WHERE id = ?`);
          stmt.run(session.id);
        } catch {}
      }
    }
  }

  cancelSession(chatId, userId) {
    const key = makeKey(chatId, userId);
    const session = this.memorySessions.get(key);
    let wasActive = false;

    if (session) {
      wasActive = true;
      if (session.tempPath && fs.existsSync(session.tempPath)) {
        cleanupManager.cleanupJobFiles(null, [session.tempPath]);
      }
      this.memorySessions.delete(key);

      if (this.db) {
        try {
          const stmt = this.db.prepare(`UPDATE download_sessions SET status = 'CANCELLED' WHERE id = ?`);
          stmt.run(session.id);
        } catch {}
      }
    }

    return wasActive;
  }

  cleanupExpired() {
    const now = Date.now();
    for (const [key, session] of this.memorySessions.entries()) {
      if (now > session.expiresAt) {
        if (session.tempPath && fs.existsSync(session.tempPath)) {
          cleanupManager.cleanupJobFiles(null, [session.tempPath]);
        }
        this.memorySessions.delete(key);
      }
    }

    if (this.db) {
      try {
        const stmt = this.db.prepare(`
          DELETE FROM download_sessions 
          WHERE expires_at < ? OR status IN ('COMPLETED', 'CANCELLED', 'FAILED')
        `);
        stmt.run(now);
      } catch {}
    }
  }
}

const sessionManager = new SessionManager();

module.exports = {
  SessionManager,
  sessionManager,
  normalizeId,
  makeKey
};
