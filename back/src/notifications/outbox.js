// P12c: the confirmation note is a row in the booking's own transaction (the outbox). A relay publishes it to the
// broker FIRST and marks it published SECOND, so a crash in between publishes twice, never zero times. The email
// service therefore skips a note it has already handled (emails.note_id is the primary key).
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const STREAM = "notes";
const GROUP = "email-service";

export class OutboxRelay {
  published = 0;
  #pool;
  #broker;
  #stopping = false;
  #loop = null;

  constructor({ pool, broker }) {
    this.#pool = pool;
    this.#broker = broker;
  }

  start() {
    this.#loop = (async () => {
      while (!this.#stopping) {
        try {
          if ((await this.#once()) === 0) await sleep(100);
        } catch {
          await sleep(500); // the database or the broker is away: try again
        }
      }
    })();
  }

  async #once() {
    const { rows } = await this.#pool.query(
      "SELECT id, payload FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT 20");
    for (const row of rows) {
      await this.#broker.xAdd(STREAM, "*", { id: String(row.id), payload: JSON.stringify(row.payload) }); // 1. publish
      await this.#pool.query("UPDATE outbox SET published_at = now() WHERE id = $1", [row.id]); // 2. mark
      this.published += 1;
    }
    return rows.length;
  }

  async stop() {
    this.#stopping = true;
    await this.#loop;
  }
}

// Here it runs inside the same program as the API. P13 asks whether it should be its own service.
export class EmailService {
  sent = 0;
  skipped = 0;
  #pool;
  #reader;
  #stopping = false;
  #loop = null;

  constructor({ pool, brokerReader }) {
    this.#pool = pool;
    this.#reader = brokerReader; // its own connection: a waiting read must not block anyone else
  }

  async start() {
    await this.#reader.xGroupCreate(STREAM, GROUP, "0", { MKSTREAM: true }).catch((error) => {
      if (!String(error.message).includes("BUSYGROUP")) throw error;
    });
    this.#loop = (async () => {
      while (!this.#stopping) {
        try {
          const batches = await this.#reader.xReadGroup(GROUP, "email-1", { key: STREAM, id: ">" },
            { COUNT: 10, BLOCK: 300 });
          for (const batch of batches ?? []) {
            for (const message of batch.messages) await this.#handle(message);
          }
        } catch {
          await sleep(500);
        }
      }
    })();
  }

  async #handle(message) {
    const noteId = Number(message.message.id);
    const { rowCount } = await this.#pool.query(
      "INSERT INTO emails (note_id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (note_id) DO NOTHING",
      [noteId, message.message.payload]);
    if (rowCount === 1) this.sent += 1; // the email is "sent" (simulated) exactly once per note
    else this.skipped += 1;
    await this.#reader.xAck(STREAM, GROUP, message.id);
  }

  async stop() {
    this.#stopping = true;
    await this.#loop;
  }
}
