// Cache-aside for the search answer (P08). PostgreSQL stays the source of truth.
// Key: availability:v{version}:{checkIn}:{checkOut}. Every successful booking or cancellation bumps the version,
// so old keys are never read again and simply expire (TTL 30 s). Booking itself NEVER reads the cache.

export class NoCache {
  hits = 0;
  misses = 0;
  async get() { this.misses += 1; return null; }
  async set() {}
  async invalidate() {}
}

export class RedisAvailabilityCache {
  hits = 0;
  misses = 0;
  #client;
  #ttl;

  constructor(client, { ttlSeconds = 30 } = {}) {
    this.#client = client;
    this.#ttl = ttlSeconds;
  }

  async #key(checkIn, checkOut) {
    const version = (await this.#client.get("availability:version")) ?? "0";
    return `availability:v${version}:${checkIn}:${checkOut}`;
  }

  // A cache that is down is a cache that missed: the search still works, from the database.
  async get(checkIn, checkOut) {
    try {
      const text = await this.#client.get(await this.#key(checkIn, checkOut));
      if (text === null) { this.misses += 1; return null; }
      this.hits += 1;
      return JSON.parse(text);
    } catch {
      this.misses += 1;
      return null;
    }
  }

  async set(checkIn, checkOut, rooms) {
    try {
      await this.#client.set(await this.#key(checkIn, checkOut), JSON.stringify(rooms), { EX: this.#ttl });
    } catch { /* the cache may forget */ }
  }

  async invalidate() {
    try {
      await this.#client.incr("availability:version");
    } catch { /* if Redis is down, the 30 s TTL still bounds how old an answer can be */ }
  }
}

// For tests and for running without Redis.
export class MemoryAvailabilityCache {
  hits = 0;
  misses = 0;
  #entries = new Map();
  #version = 0;
  #ttlMs;

  constructor({ ttlSeconds = 30 } = {}) {
    this.#ttlMs = ttlSeconds * 1000;
  }

  async get(checkIn, checkOut) {
    const entry = this.#entries.get(`v${this.#version}:${checkIn}:${checkOut}`);
    if (!entry || entry.expires < Date.now()) { this.misses += 1; return null; }
    this.hits += 1;
    return entry.rooms;
  }

  async set(checkIn, checkOut, rooms) {
    this.#entries.set(`v${this.#version}:${checkIn}:${checkOut}`, { rooms, expires: Date.now() + this.#ttlMs });
  }

  async invalidate() { this.#version += 1; }
}
