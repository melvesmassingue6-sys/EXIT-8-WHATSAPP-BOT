/**
 * EXIT 8 — Download Engine Queue
 * Fila controlada com concorrência máxima de 1 download simultâneo para estabilidade da VPS
 */

const config = require('./config');

class DownloadQueue {
  constructor(concurrency = config.maxConcurrentDownloads) {
    this.concurrency = concurrency;
    this.activeCount = 0;
    this.queue = [];
  }

  isBusy() {
    return this.activeCount >= this.concurrency;
  }

  getQueueLength() {
    return this.queue.length;
  }

  async enqueue(taskFn, metadata = {}) {
    return new Promise((resolve, reject) => {
      this.queue.push({
        taskFn,
        metadata,
        resolve,
        reject,
        enqueuedAt: Date.now()
      });

      this._processNext();
    });
  }

  async _processNext() {
    if (this.activeCount >= this.concurrency || this.queue.length === 0) {
      return;
    }

    this.activeCount++;
    const item = this.queue.shift();

    try {
      const result = await item.taskFn();
      item.resolve(result);
    } catch (err) {
      item.reject(err);
    } finally {
      this.activeCount--;
      setImmediate(() => this._processNext());
    }
  }
}

const downloadQueue = new DownloadQueue();

module.exports = {
  DownloadQueue,
  downloadQueue
};
