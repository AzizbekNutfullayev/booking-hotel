// A unit of work runs `work(store, tx)` as ONE atomic step and decides whether to keep the result.
// work returns { commit: boolean, reservationId?, result, confirmation? }.
//   run(work)                       -> returns what work returned
//   runWithKey(key, hash, work)     -> claims an idempotency key in the same step (P11); returns
//                                      { status: "done", value } | { status: "replayed", reservationId } | { status: "reused" }
import { InMemoryReservationStore, PostgresReservationStore } from "./internal.js";

export class InMemoryUnitOfWork {
  #store;
  #keys = new Map(); // key -> { hash, reservationId }
  #inflight = new Map(); // key -> promise of the first request still running

  constructor(store) {
    this.#store = store;
  }

  async run(work) {
    return work(this.#store, null);
  }

  async runWithKey(key, hash, work) {
    while (this.#inflight.has(key)) await this.#inflight.get(key).catch(() => {});
    const known = this.#keys.get(key);
    if (known) {
      return known.hash === hash ? { status: "replayed", reservationId: known.reservationId } : { status: "reused" };
    }
    const running = (async () => {
      const value = await work(this.#store, null);
      if (value.commit) this.#keys.set(key, { hash, reservationId: value.reservationId });
      return value;
    })();
    this.#inflight.set(key, running);
    try {
      return { status: "done", value: await running };
    } finally {
      this.#inflight.delete(key);
    }
  }
}

export class PostgresUnitOfWork {
  #pool;

  constructor(pool) {
    this.#pool = pool;
  }

  async #transaction(fn) {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const value = await fn(client);
      await client.query(value.commit === false ? "ROLLBACK" : "COMMIT");
      return value;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* the connection may already be gone */ }
      throw error;
    } finally {
      client.release();
    }
  }

  run(work) {
    return this.#transaction((client) => work(new PostgresReservationStore(client), client));
  }

  // 1. Claim the key (it is the primary key, so a second request with the same key waits here until
  //    this transaction ends). 2. Book. 3. Remember the answer next to the key. All in one transaction.
  async runWithKey(key, hash, work) {
    let duplicate = false;
    const value = await this.#transaction(async (client) => {
      try {
        await client.query("SAVEPOINT claim");
        await client.query("INSERT INTO idempotency_keys (key, request_hash) VALUES ($1, $2)", [key, hash]);
      } catch (error) {
        if (error.code !== "23505") throw error;
        duplicate = true; // "duplicate key": this is a retry. Do not book.
        return { commit: false };
      }
      const done = await work(new PostgresReservationStore(client), client);
      if (done.commit) {
        await client.query("UPDATE idempotency_keys SET reservation_id = $2 WHERE key = $1", [key, done.reservationId]);
      }
      return done;
    });

    if (!duplicate) return { status: "done", value };
    const { rows } = await this.#pool.query(
      "SELECT reservation_id, request_hash FROM idempotency_keys WHERE key = $1", [key]);
    if (rows.length === 0) return this.runWithKey(key, hash, work); // the first request rolled back: try again
    return rows[0].request_hash === hash
      ? { status: "replayed", reservationId: rows[0].reservation_id }
      : { status: "reused" };
  }
}

export { InMemoryReservationStore };
