// P12b: the booking (hotel database) and its deposit (payments database) commit together or not at all.
// Two-phase commit by hand: both sides PREPARE (a promise that survives a crash), the app writes its decision
// in the hotel database, then both COMMIT PREPARED. A crashed app finishes the job from that decision (recover).
import { randomUUID } from "node:crypto";

import { BookingResult, OverlapRejected, Reservation, confirmationFor } from "../reservations/index.js";

export class TwoPhaseDepositFlow {
  #hotel;
  #payments;
  #makeStore;
  #rate;
  #crashAfterPrepare;

  constructor({ hotelPool, paymentsPool, makeStore, ratePerNightEur = 120, crashAfterPrepare = false }) {
    this.#hotel = hotelPool;
    this.#payments = paymentsPool;
    this.#makeStore = makeStore;
    this.#rate = ratePerNightEur;
    this.#crashAfterPrepare = crashAfterPrepare;
  }

  async book(guest, room, stay) {
    const gid = randomUUID().replaceAll("-", "").slice(0, 12); // hex only, safe inside the SQL text below
    const hotel = await this.#hotel.connect();
    const pay = await this.#payments.connect();
    let hotelPrepared = false;
    let payPrepared = false;
    let decided = false;
    try {
      await hotel.query("BEGIN");
      const store = this.#makeStore(hotel);
      if (await store.hasOverlap(room, stay)) {
        await hotel.query("ROLLBACK");
        return { result: new BookingResult("Unavailable") };
      }
      const reservation = new Reservation(await this.#makeStore(this.#hotel).nextReservationId(), guest, room, stay);
      try {
        await store.save(reservation);
      } catch (error) {
        if (!(error instanceof OverlapRejected)) throw error;
        await hotel.query("ROLLBACK");
        return { result: new BookingResult("Unavailable") };
      }

      await pay.query("BEGIN");
      await pay.query("INSERT INTO deposits (reservation_id, amount_eur, guest_email) VALUES ($1, $2, $3)",
        [reservation.id, stay.nights() * this.#rate, guest.email]);

      // Phase 1: both sides promise they can commit.
      await hotel.query(`PREPARE TRANSACTION 'hotel-${gid}'`);
      hotelPrepared = true;
      await pay.query(`PREPARE TRANSACTION 'pay-${gid}'`);
      payPrepared = true;

      // The decision, written down in the hotel database BEFORE anything is committed.
      await this.#hotel.query("INSERT INTO two_phase_decisions (gid, decision) VALUES ($1, 'commit')", [gid]);
      decided = true;
      if (this.#crashAfterPrepare) {
        console.log(`CRASH SWITCH: dying between the phases (gid ${gid}).`);
        process.exit(1);
      }

      // Phase 2.
      await this.#hotel.query(`COMMIT PREPARED 'hotel-${gid}'`);
      await this.#payments.query(`COMMIT PREPARED 'pay-${gid}'`);
      return { result: new BookingResult("Accepted", reservation.id), confirmation: confirmationFor(reservation) };
    } catch (error) {
      if (decided) throw error; // the decision is "commit": recover() will finish it
      await this.#abort(hotel, hotelPrepared ? `hotel-${gid}` : null, pay, payPrepared ? `pay-${gid}` : null);
      if (error.code === "23514" || error.code === "23505" || error.code === "XX000") {
        return { result: new BookingResult("PaymentDeclined") };
      }
      throw error;
    } finally {
      hotel.release();
      pay.release();
    }
  }

  async #abort(hotel, hotelGid, pay, payGid) {
    const quiet = (promise) => promise.catch(() => {});
    await quiet(hotelGid ? this.#hotel.query(`ROLLBACK PREPARED '${hotelGid}'`) : hotel.query("ROLLBACK"));
    await quiet(payGid ? this.#payments.query(`ROLLBACK PREPARED '${payGid}'`) : pay.query("ROLLBACK"));
  }

  // Run at start. Every prepared transaction is finished by the written decision; no decision means roll back.
  async recover() {
    const finished = [];
    for (const [pool, prefix] of [[this.#hotel, "hotel-"], [this.#payments, "pay-"]]) {
      const { rows } = await pool.query(
        "SELECT gid FROM pg_prepared_xacts WHERE database = current_database() AND gid LIKE $1", [`${prefix}%`]);
      for (const { gid } of rows) {
        const id = gid.slice(prefix.length);
        const decision = (await this.#hotel.query("SELECT decision FROM two_phase_decisions WHERE gid = $1", [id]))
          .rows[0]?.decision;
        const verb = decision === "commit" ? "COMMIT PREPARED" : "ROLLBACK PREPARED";
        await pool.query(`${verb} '${gid}'`);
        finished.push({ gid, did: verb });
      }
    }
    return finished;
  }
}
