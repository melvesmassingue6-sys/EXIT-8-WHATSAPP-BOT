'use strict';

/**
 * EXIT 8 — Gerenciador Central de Estados de Download e Pesquisas
 * Adaptador integrado ao DownloadEngine SessionManager com persistência SQLite
 */

const { sessionManager, normalizeId, makeKey } = require('./downloadEngine/sessionManager');

class DownloadStateManager {
  setPendingSearch(chatId, userId, query, results, rawUser = null) {
    return sessionManager.createSearchSession(chatId, userId, query, results, rawUser);
  }

  setPendingLink(chatId, userId, urlOrPath, platform = 'video', title = null, tempPath = null, rawUser = null) {
    return sessionManager.createLinkSession(chatId, userId, urlOrPath, platform, title, tempPath, rawUser);
  }

  getPending(chatId, userId) {
    const session = sessionManager.getSession(chatId, userId);
    if (!session) return null;
    return {
      ...session,
      type: session.type === 'SEARCH' ? 'search' : 'link'
    };
  }

  hasPending(chatId, userId) {
    return sessionManager.hasSession(chatId, userId);
  }

  selectOption(chatId, userId, optionNum) {
    return sessionManager.selectOption(chatId, userId, optionNum);
  }

  selectFormat(chatId, userId, formatChoice) {
    return sessionManager.selectFormat(chatId, userId, formatChoice);
  }

  markCompleted(chatId, userId) {
    return sessionManager.completeSession(chatId, userId);
  }

  cancelPending(chatId, userId) {
    return sessionManager.cancelSession(chatId, userId);
  }

  cleanupExpired() {
    return sessionManager.cleanupExpired();
  }
}

const downloadStateManager = new DownloadStateManager();

module.exports = {
  DownloadStateManager,
  downloadStateManager,
  normalizeId,
  makeKey
};
