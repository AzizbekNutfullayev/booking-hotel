// P12c step 5: the front desk's tablet can edit a "special request" while offline, so a plain "last write wins"
// would silently lose an edit. Each machine counts its own edits (a version vector, e.g. {web: 2, tablet: 1}).
//   incoming newer than stored  -> accepted
//   incoming older than stored  -> refused (Stale)
//   neither is newer            -> a CLASH: both texts are kept in the clashes table for the front desk
const MACHINES = ["web", "tablet"];
const atLeast = (a, b) => MACHINES.every((m) => (a[m] ?? 0) >= (b[m] ?? 0));

export class SpecialRequests {
  #repo;
  #exists;

  // exists(id) -> boolean: does this reservation exist?
  constructor(repo, exists) {
    this.#repo = repo;
    this.#exists = exists;
  }

  async submit(reservationId, body) {
    if (!(await this.#exists(reservationId))) return { status: "notfound" };
    const { machine, text, vector } = body;
    if (!MACHINES.includes(machine) || typeof text !== "string" || typeof vector !== "object" || vector === null
      || !MACHINES.every((m) => vector[m] === undefined || Number.isInteger(vector[m]) && vector[m] >= 0)) {
      return { status: "invalid", message: "machine (web|tablet), text and a vector of whole numbers are required" };
    }
    const incoming = { web: vector.web ?? 0, tablet: vector.tablet ?? 0 };
    const stored = await this.#repo.get(reservationId);
    if (stored === null) {
      await this.#repo.put(reservationId, text, incoming);
      return { status: "accepted", vector: incoming };
    }
    const newer = atLeast(incoming, stored.vector);
    const older = atLeast(stored.vector, incoming);
    if (newer && older) {
      if (stored.text === text) return { status: "accepted", vector: incoming }; // the same edit again
    } else if (newer) {
      await this.#repo.put(reservationId, text, incoming);
      return { status: "accepted", vector: incoming };
    } else if (older) {
      return { status: "stale" };
    }
    const clashId = await this.#repo.addClash(reservationId, stored, { text, vector: incoming });
    return { status: "clash", clashId };
  }
}

export class MemorySpecialRequestRepo {
  #rows = new Map();
  clashes = [];

  async get(id) { return this.#rows.get(id) ?? null; }
  async put(id, text, vector) { this.#rows.set(id, { text, vector }); }
  async addClash(id, current, incoming) {
    this.clashes.push({ reservationId: id, current, incoming });
    return this.clashes.length;
  }
}

export class PostgresSpecialRequestRepo {
  #pool;

  constructor(pool) {
    this.#pool = pool;
  }

  async get(id) {
    const { rows } = await this.#pool.query("SELECT text, vector FROM special_requests WHERE reservation_id = $1", [id]);
    return rows[0] ?? null;
  }

  async put(id, text, vector) {
    await this.#pool.query(
      `INSERT INTO special_requests (reservation_id, text, vector) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (reservation_id) DO UPDATE SET text = $2, vector = $3::jsonb`, [id, text, JSON.stringify(vector)]);
  }

  async addClash(id, current, incoming) {
    const { rows } = await this.#pool.query(
      `INSERT INTO clashes (reservation_id, current_text, current_vector, incoming_text, incoming_vector)
       VALUES ($1, $2, $3::jsonb, $4, $5::jsonb) RETURNING id`,
      [id, current.text, JSON.stringify(current.vector), incoming.text, JSON.stringify(incoming.vector)]);
    return rows[0].id;
  }
}
