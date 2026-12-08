/**
 * EXIT 8 — Sistema Global de Fila e Processamento Sequencial (FIFO)
 * 
 * Garante que:
 * 1. Apenas UMA requisição/operação protegida é executada por vez em todo o bot.
 * 2. A requisição seguinte só começa após a anterior terminar e a resposta ser enviada.
 * 3. Falhas ou timeouts não travam a fila (libertação segura garantida).
 * 4. Fila limitada (rejeição amigável ao atingir capacidade máxima).
 * 5. Suporte a prioridade não-preemptiva (comandos administrativos e interações de duelos/quiz).
 * 6. Monitorização de recursos (RAM e limpeza de temporários).
 */

const fs = require('fs');
const path = require('path');

class GlobalQueue {
  constructor(options = {}) {
    this.maxQueueSize = options.maxQueueSize || parseInt(process.env.BOT_MAX_QUEUE || '30', 10);
    this.defaultTimeoutMs = options.defaultTimeoutMs || parseInt(process.env.BOT_CMD_TIMEOUT_MS || '60000', 10);
    this.mediaTimeoutMs = options.mediaTimeoutMs || parseInt(process.env.BOT_MEDIA_TIMEOUT_MS || '90000', 10);
    
    this.queue = [];
    this.isProcessing = false;
    this.currentJob = null;
    
    this.stats = {
      totalEnqueued: 0,
      totalProcessed: 0,
      totalFailed: 0,
      totalTimedOut: 0,
      totalRejectedFull: 0,
      waitTimesMs: [],
      execTimesMs: []
    };

    this.tempDir = path.join(__dirname, '..', 'assets', 'temp');
    if (!fs.existsSync(this.tempDir)) {
      try { fs.mkdirSync(this.tempDir, { recursive: true }); } catch {}
    }
  }

  /**
   * Verifica se a fila de espera atingiu o limite configurado
   */
  isFull() {
    return this.queue.length >= this.maxQueueSize;
  }

  /**
   * Retorna a quantidade de requisições pendentes na fila
   */
  getQueueLength() {
    return this.queue.length;
  }

  /**
   * Verifica se o bot está atualmente a processar alguma requisição
   */
  isBusy() {
    return this.isProcessing;
  }

  /**
   * Retorna os dados da requisição em execução
   */
  getCurrentJob() {
    if (!this.currentJob) return null;
    return {
      id: this.currentJob.id,
      type: this.currentJob.type,
      cmd: this.currentJob.cmd,
      userId: this.currentJob.userId,
      chatId: this.currentJob.chatId,
      startedAt: this.currentJob.startedAt,
      runningTimeMs: Date.now() - this.currentJob.startedAt
    };
  }

  /**
   * Retorna estatísticas completas da fila e saúde do sistema
   */
  getStatus() {
    const mem = process.memoryUsage();
    const waitSum = this.stats.waitTimesMs.reduce((a, b) => a + b, 0);
    const avgWait = this.stats.waitTimesMs.length ? Math.round(waitSum / this.stats.waitTimesMs.length) : 0;
    
    const execSum = this.stats.execTimesMs.reduce((a, b) => a + b, 0);
    const avgExec = this.stats.execTimesMs.length ? Math.round(execSum / this.stats.execTimesMs.length) : 0;

    return {
      isProcessing: this.isProcessing,
      pendingCount: this.queue.length,
      maxQueueSize: this.maxQueueSize,
      currentJob: this.getCurrentJob(),
      totalEnqueued: this.stats.totalEnqueued,
      totalProcessed: this.stats.totalProcessed,
      totalFailed: this.stats.totalFailed,
      totalTimedOut: this.stats.totalTimedOut,
      totalRejectedFull: this.stats.totalRejectedFull,
      avgWaitTimeMs: avgWait,
      avgExecTimeMs: avgExec,
      memory: {
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024)
      }
    };
  }

  /**
   * Adiciona uma tarefa à fila global.
   * 
   * @param {Function} taskFn Função assíncrona que executa a operação e aguarda o envio da resposta.
   * @param {Object} metadata Metadados da requisição { type, cmd, userId, chatId, priority, timeoutMs, onTimeout, onError }
   * @returns {Object} { accepted: boolean, id?: string, position?: number, promise?: Promise, reason?: string }
   */
  enqueue(taskFn, metadata = {}) {
    if (this.isFull()) {
      this.stats.totalRejectedFull++;
      return {
        accepted: false,
        reason: 'FULL',
        queueLength: this.queue.length,
        maxQueueSize: this.maxQueueSize
      };
    }

    const id = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const priority = Number(metadata.priority || 0);
    const timeoutMs = Number(metadata.timeoutMs || this.defaultTimeoutMs);

    const job = {
      id,
      type: metadata.type || 'command',
      cmd: metadata.cmd || 'unknown',
      userId: metadata.userId || '',
      chatId: metadata.chatId || '',
      priority,
      timeoutMs,
      enqueuedAt: Date.now(),
      startedAt: 0,
      timedOut: false,
      finished: false,
      taskFn,
      onTimeout: metadata.onTimeout,
      onError: metadata.onError,
      resolve: null,
      reject: null
    };

    const promise = new Promise((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
    });

    job.promise = promise;

    // Inserção ordenada por prioridade (não-preemptiva) mantendo FIFO dentro do mesmo nível
    if (priority > 0) {
      let insertIdx = -1;
      for (let i = 0; i < this.queue.length; i++) {
        if (this.queue[i].priority < priority) {
          insertIdx = i;
          break;
        }
      }
      if (insertIdx !== -1) {
        this.queue.splice(insertIdx, 0, job);
      } else {
        this.queue.push(job);
      }
    } else {
      this.queue.push(job);
    }

    this.stats.totalEnqueued++;
    const position = this.queue.indexOf(job) + 1;

    // Se o bot estiver livre, inicia o processamento imediatamente
    if (!this.isProcessing) {
      this._processNext();
    }

    return {
      accepted: true,
      id,
      position,
      promise
    };
  }

  /**
   * Processador central estritamente sequencial
   */
  async _processNext() {
    if (this.isProcessing) return;
    if (this.queue.length === 0) return;

    this.isProcessing = true;
    const job = this.queue.shift();
    this.currentJob = job;
    job.startedAt = Date.now();

    const waitTime = job.startedAt - job.enqueuedAt;
    this.stats.waitTimesMs.push(waitTime);
    if (this.stats.waitTimesMs.length > 250) this.stats.waitTimesMs.shift();

    let timeoutTimer = null;
    if (job.timeoutMs > 0) {
      timeoutTimer = setTimeout(async () => {
        if (job.finished) return;
        job.timedOut = true;
        this.stats.totalTimedOut++;
        console.warn(`[FILA TIMEOUT] Requisição ${job.id} (${job.type}:${job.cmd}) excedeu ${job.timeoutMs}ms.`);

        if (typeof job.onTimeout === 'function') {
          try {
            await job.onTimeout();
          } catch (tErr) {
            console.error('[FILA TIMEOUT ERROR] Falha no callback onTimeout:', tErr.message);
          }
        }

        this._finish(job, new Error(`TIMEOUT: Operação excedeu limite de ${job.timeoutMs}ms`));
      }, job.timeoutMs);
      timeoutTimer.unref?.();
    }

    try {
      const result = await job.taskFn();
      if (!job.timedOut) {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        this.stats.totalProcessed++;
        this._finish(job, null, result);
      }
    } catch (err) {
      if (!job.timedOut) {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        this.stats.totalFailed++;
        console.error(`[FILA ERRO] Falha ao processar ${job.id} (${job.cmd}):`, err.message);

        if (typeof job.onError === 'function') {
          try {
            await job.onError(err);
          } catch (oErr) {
            console.error('[FILA ON_ERROR] Falha no callback onError:', oErr.message);
          }
        }

        this._finish(job, err);
      }
    }
  }

  /**
   * Finaliza o ciclo de vida de um job e avança para a próxima requisição
   */
  _finish(job, err, result) {
    if (job.finished) return;
    job.finished = true;

    const execTime = Date.now() - job.startedAt;
    this.stats.execTimesMs.push(execTime);
    if (this.stats.execTimesMs.length > 250) this.stats.execTimesMs.shift();

    this.currentJob = null;
    this.isProcessing = false;

    // Limpeza de recursos e verificação de memória
    this._checkMemoryAndCleanup();

    // Notificar os ouvintes do Promise do job
    if (err) {
      job.reject?.(err);
    } else {
      job.resolve?.(result);
    }

    // Avançar para a próxima requisição imediatamente
    setImmediate(() => this._processNext());
  }

  /**
   * Monitorização de memória e limpeza preventiva de temporários
   */
  _checkMemoryAndCleanup() {
    try {
      const mem = process.memoryUsage();
      const rssMb = Math.round(mem.rss / 1024 / 1024);

      // Se o uso de RSS ultrapassar 650MB num servidor de 954MB, limpa temporários
      if (rssMb > 650) {
        console.warn(`[FILA MEMÓRIA] Consumo de RAM elevado (${rssMb}MB). A executar limpeza de ficheiros temporários...`);
        this.cleanupTempFiles(true);
        if (typeof global.gc === 'function') {
          try { global.gc(); } catch {}
        }
      }
    } catch {}
  }

  /**
   * Limpa ficheiros temporários em assets/temp mais antigos que maxAgeMs
   */
  cleanupTempFiles(forceAll = false, maxAgeMs = 3 * 60 * 1000) {
    try {
      if (!fs.existsSync(this.tempDir)) return;
      const files = fs.readdirSync(this.tempDir);
      const now = Date.now();

      for (const file of files) {
        if (file.startsWith('.')) continue;
        const filePath = path.join(this.tempDir, file);
        try {
          const stats = fs.statSync(filePath);
          if (forceAll || (now - stats.mtimeMs > maxAgeMs)) {
            fs.unlinkSync(filePath);
          }
        } catch {}
      }
    } catch (err) {
      console.warn('[FILA LIMPEZA] Falha ao limpar temporários:', err.message);
    }
  }
}

// Exporta instância única (Singleton Global)
const globalQueue = new GlobalQueue();

module.exports = {
  GlobalQueue,
  globalQueue
};
