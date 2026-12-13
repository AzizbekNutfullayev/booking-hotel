import { Confirmation } from "../notifications/index.js";
import { Reservation } from "./domain.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class BookingResult {
  constructor(outcome, reservationId = null) {
    this.outcome = outcome;
    this.reservationId = reservationId;
  }

  toString() {
    return this.reservationId === null ? this.outcome : `${this.outcome} ${this.reservationId}`;
  }
}

export class BookingService {
  // catalog is a RoomCatalog, store is a ReservationStore, sender is a NotificationSender.
  // The service never names a concrete class. Every call is awaited, so a database store fits later.
  constructor(catalog, store, sender, slowStepMs = 0) {
    this.catalog = catalog;
    this.store = store;
    this.sender = sender;
    this.slowStepMs = slowStepMs;
  }

  async findFreeRooms(stay) {
    const free = [];
    for (const room of await this.catalog.listRooms()) {
      if (!(await this.store.hasOverlap(room, stay))) free.push(room);
    }
    return free;
  }

  async reserve(guest, room, stay) {
    if (!stay.isValid()) return new BookingResult("InvalidDates");
    if (await this.store.hasOverlap(room, stay)) return new BookingResult("Unavailable");

    await sleep(this.slowStepMs); // 0 normally; the race demo makes this step slow

    const reservation = new Reservation(`R${101 + (await this.store.count())}`, guest, room, stay);
    await this.store.save(reservation);
    await this.sender.sendConfirmation(new Confirmation({
      reservationId: reservation.id,
      guestName: guest.name,
      guestEmail: guest.email,
      roomNumber: room.number,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
    }));
    return new BookingResult("Accepted", reservation.id);
  }

  async cancel(reservationId) {
    const reservation = await this.store.find(reservationId);
    return reservation !== null && reservation.cancel();
  }
}
