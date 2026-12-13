import { createHash } from "node:crypto";

import { Confirmation } from "../notifications/index.js";
import { OverlapRejected } from "./errors.js";
import { Reservation } from "./domain.js";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class BookingResult {
  constructor(outcome, reservationId = null, { replayed = false } = {}) {
    this.outcome = outcome;
    this.reservationId = reservationId;
    this.replayed = replayed;
  }

  toString() {
    return this.reservationId === null ? this.outcome : `${this.outcome} ${this.reservationId}`;
  }
}

export function confirmationFor(reservation) {
  return new Confirmation({
    reservationId: reservation.id,
    guestName: reservation.guest.name,
    guestEmail: reservation.guest.email,
    roomNumber: reservation.room.number,
    checkIn: reservation.stay.checkIn,
    checkOut: reservation.stay.checkOut,
  });
}

// Two requests are "the same booking" when this hash is equal.
export function requestHashOf(guest, room, stay) {
  return createHash("sha256")
    .update([guest.name, guest.email, room.number, stay.checkIn, stay.checkOut].join("|"))
    .digest("hex");
}

export class BookingService {
  // catalog is a RoomCatalog, store is a ReservationStore, sender is a NotificationSender.
  // The service never names a concrete class. Every call is awaited, so a database store fits.
  // unitOfWork (optional) makes "claim the idempotency key + book" one atomic step (P11).
  constructor(catalog, store, sender, { slowStepMs = 0, unitOfWork = null, depositFlow = null } = {}) {
    this.catalog = catalog;
    this.store = store;
    this.sender = sender;
    this.slowStepMs = slowStepMs;
    this.unitOfWork = unitOfWork;
    this.depositFlow = depositFlow; // P12b/P12c: books together with a deposit (two-phase commit or a saga)
  }

  // A search may be a moment old (it can be answered by a replica and by the cache).
  async findFreeRooms(stay) {
    const free = [];
    for (const room of await this.catalog.listRooms()) {
      if (!(await this.store.hasOverlap(room, stay, { allowStale: true }))) free.push(room);
    }
    return free;
  }

  async reserve(guest, room, stay, { idempotencyKey = null } = {}) {
    if (!stay.isValid()) return new BookingResult("InvalidDates");

    if (this.depositFlow) {
      const done = await this.depositFlow.book(guest, room, stay, { idempotencyKey });
      if (done.confirmation) await this.sender.sendConfirmation(done.confirmation);
      return done.result;
    }

    if (idempotencyKey === null || this.unitOfWork === null) {
      const done = await this.#book(this.store, guest, room, stay);
      if (done.confirmation) await this.sender.sendConfirmation(done.confirmation);
      return done.result;
    }

    const outcome = await this.unitOfWork.runWithKey(
      idempotencyKey,
      requestHashOf(guest, room, stay),
      (txStore) => this.#book(txStore, guest, room, stay),
    );
    if (outcome.status === "reused") return new BookingResult("KeyReused");
    if (outcome.status === "replayed") return new BookingResult("Accepted", outcome.reservationId, { replayed: true });
    if (outcome.value.confirmation) await this.sender.sendConfirmation(outcome.value.confirmation); // after the commit
    return outcome.value.result;
  }

  // The booking rule: check, then save. When the check passes for two requests at once,
  // the store's save refuses the second one (OverlapRejected) and the guest hears "Unavailable".
  async #book(store, guest, room, stay) {
    if (await store.hasOverlap(room, stay)) return { commit: false, result: new BookingResult("Unavailable") };

    await sleep(this.slowStepMs); // 0 normally; the race demo makes this step slow

    const reservation = new Reservation(await store.nextReservationId(), guest, room, stay);
    try {
      await store.save(reservation);
    } catch (error) {
      if (error instanceof OverlapRejected) return { commit: false, result: new BookingResult("Unavailable") };
      throw error;
    }
    return {
      commit: true,
      reservationId: reservation.id,
      result: new BookingResult("Accepted", reservation.id),
      confirmation: confirmationFor(reservation),
    };
  }

  async cancel(reservationId) {
    const reservation = await this.store.find(reservationId);
    if (reservation === null || !reservation.cancel()) return false;
    await this.store.update(reservation); // a database store must write the new status
    await this.depositFlow?.afterCancel?.(reservationId);
    return true;
  }

  // A page for one reservation. fresh = true means "do not read a copy that may be a moment old".
  async view(reservationId, { fresh = false } = {}) {
    return this.store.view(reservationId, { fresh });
  }
}
