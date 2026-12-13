const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Simulated: sends nothing and needs no network. delayMs pretends the mail server is slow.
export class EmailNotificationSender {
  sent = 0;
  #delayMs;

  constructor({ delayMs = 0 } = {}) {
    this.#delayMs = delayMs;
  }

  async sendConfirmation(confirmation) {
    if (this.#delayMs > 0) await sleep(this.#delayMs);
    this.sent += 1;
  }
}

// Hands each confirmation to a background loop, so the booking answers at once (P10).
// The queue is BOUNDED: when it is full the new note is refused and counted, never kept without limit.
export class QueuedNotificationSender {
  #inner;
  #maxWaiting;
  #waiting = [];
  #running = false;
  accepted = 0;
  sent = 0;
  failed = 0;
  rejected = 0;

  constructor(inner, { maxWaiting = 10 } = {}) {
    this.#inner = inner;
    this.#maxWaiting = maxWaiting;
  }

  sendConfirmation(confirmation) {
    if (this.#waiting.length >= this.#maxWaiting) {
      this.rejected += 1; // backpressure: refuse work, countably
      return;
    }
    this.#waiting.push(confirmation);
    this.accepted += 1;
    this.#pump();
  }

  async #pump() {
    if (this.#running) return;
    this.#running = true;
    try {
      while (this.#waiting.length > 0) {
        const next = this.#waiting.shift();
        try {
          await this.#inner.sendConfirmation(next);
          this.sent += 1;
        } catch {
          this.failed += 1;
        }
      }
    } finally {
      this.#running = false;
    }
  }

  // The four counters that GET /stats publishes.
  counts() {
    return { accepted: this.accepted, sent: this.sent, rejected: this.rejected, waiting: this.#waiting.length };
  }

  // Called when the app stops: finish what is already queued. Notes that were never queued are not covered.
  async drain() {
    while (this.#waiting.length > 0 || this.#running) await sleep(10);
  }
}
