// P12c: the card company will not hold a transaction open for the hotel, so a booking becomes three steps,
// each its own commit: HOLD the room (Pending), CHARGE the card, CONFIRM. A step that fails is undone by a
// compensating step (release the room); a charge that went through is undone by a refund, never by a rollback.
import { BookingResult, OverlapRejected, Reservation, ReservationStatus } from "../reservations/index.js";

export class HttpCardCompany {
  #baseUrl;

  constructor(baseUrl) {
    this.#baseUrl = baseUrl;
  }

  async #call(method, url, body) {
    const response = await fetch(`${this.#baseUrl}${url}`, {
      method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(3000),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  }

  // Idempotent by key: charging twice with the same key charges once.
  async charge({ key, amountEur, guestEmail }) {
    const { status, body } = await this.#call("POST", "/charges", { key, amountEur, guestEmail });
    if (status === 402) return { ok: false };
    if (status >= 500) throw new Error(`card company answered ${status}`);
    return { ok: true, chargeId: body.chargeId };
  }

  async lookup(key) {
    const { status } = await this.#call("GET", `/charges/${key}`);
    return status === 200 ? "charged" : "none";
  }

  async refund(key) {
    const { status } = await this.#call("POST", `/charges/${key}/refund`);
    return status === 200 ? { ok: true } : { ok: false };
  }
}

export class DepositSaga {
  #pool;
  #makeStore;
  #card;
  #rate;
  #crashAfterCharge;

  constructor({ pool, makeStore, card, ratePerNightEur = 120, crashAfterCharge = false }) {
    this.#pool = pool;
    this.#makeStore = makeStore;
    this.#card = card;
    this.#rate = ratePerNightEur;
    this.#crashAfterCharge = crashAfterCharge;
  }

  async #transaction(fn) {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const value = await fn(client);
      await client.query(value?.rollback ? "ROLLBACK" : "COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async book(guest, room, stay) {
    const id = await this.#makeStore(this.#pool).nextReservationId();
    const amount = stay.nights() * this.#rate;
    const reservation = new Reservation(id, guest, room, stay, ReservationStatus.PENDING);

    // Step 1 - HOLD: the room is Pending (it already blocks the room), and the saga is written down.
    const held = await this.#transaction(async (client) => {
      const store = this.#makeStore(client);
      if (await store.hasOverlap(room, stay)) return { rollback: true, ok: false };
      try {
        await store.save(reservation);
      } catch (error) {
        if (error instanceof OverlapRejected) return { rollback: true, ok: false };
        throw error;
      }
      await client.query("INSERT INTO saga_runs (reservation_id, state, amount_eur) VALUES ($1, 'Held', $2)", [id, amount]);
      return { ok: true };
    });
    if (!held.ok) return { result: new BookingResult("Unavailable") };

    // Step 2 - CHARGE. If we cannot tell what happened (timeout), the saga stays Held and recover() asks the card company.
    const charged = await this.#card.charge({ key: `charge-${id}`, amountEur: amount, guestEmail: guest.email });
    if (!charged.ok) {
      await this.#release(id, "Declined"); // compensation: let the room go
      return { result: new BookingResult("PaymentDeclined") };
    }
    if (this.#crashAfterCharge) {
      console.log(`CRASH SWITCH: dying after the charge of ${id}.`);
      process.exit(1);
    }

    // Step 3 - CONFIRM, and write the confirmation note in the same transaction (the outbox).
    await this.#confirm(reservation);
    return { result: new BookingResult("Accepted", id) };
  }

  async #confirm(reservation) {
    await this.#transaction(async (client) => {
      await client.query("UPDATE reservations SET status = 'Confirmed' WHERE id = $1 AND status = 'Pending'", [reservation.id]);
      await client.query("UPDATE saga_runs SET state = 'Confirmed' WHERE reservation_id = $1", [reservation.id]);
      await client.query("INSERT INTO outbox (topic, payload) VALUES ('confirmation', $1::jsonb)", [JSON.stringify({
        reservationId: reservation.id, guestName: reservation.guest.name, guestEmail: reservation.guest.email,
        roomNumber: reservation.room.number, checkIn: reservation.stay.checkIn, checkOut: reservation.stay.checkOut,
      })]);
    });
  }

  async #release(reservationId, state) {
    await this.#transaction(async (client) => {
      await client.query("UPDATE reservations SET status = 'Cancelled' WHERE id = $1 AND status = 'Pending'", [reservationId]);
      await client.query("UPDATE saga_runs SET state = $2 WHERE reservation_id = $1", [reservationId, state]);
    });
  }

  // Run at start: every saga still Held is finished by asking the card company what really happened.
  async recover() {
    const { rows } = await this.#pool.query("SELECT reservation_id FROM saga_runs WHERE state = 'Held'");
    const done = [];
    for (const { reservation_id: id } of rows) {
      const outcome = await this.#card.lookup(`charge-${id}`);
      if (outcome === "charged") {
        await this.#confirm(await this.#makeStore(this.#pool).find(id));
        done.push({ id, did: "confirmed" });
      } else {
        await this.#release(id, "Released");
        done.push({ id, did: "released" });
      }
    }
    return done;
  }

  // A cancelled booking gets its deposit back. A refund that is refused goes to the front desk's in-tray.
  async afterCancel(reservationId) {
    const { rows } = await this.#pool.query("SELECT state FROM saga_runs WHERE reservation_id = $1", [reservationId]);
    if (rows[0]?.state !== "Confirmed") return;
    const refund = await this.#card.refund(`charge-${reservationId}`).catch(() => ({ ok: false }));
    if (refund.ok) {
      await this.#pool.query("UPDATE saga_runs SET state = 'Refunded' WHERE reservation_id = $1", [reservationId]);
    } else {
      await this.#makeStore(this.#pool).addRefundTask(reservationId, "refund refused by the card company");
    }
  }
}
