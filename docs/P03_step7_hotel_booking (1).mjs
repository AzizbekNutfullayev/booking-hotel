// P03 - Hotel booking, first version: one file, everything kept in memory.
//
// node P03_step7_hotel_booking.mjs          -> the normal demo
// node P03_step7_hotel_booking.mjs --race   -> two guests book the same room at the same moment

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The stay: check-in day included, check-out day excluded (half-open).
// Dates are ISO strings ("2026-11-12"), which compare correctly as text.
class DateRange {
  constructor(checkIn, checkOut) {
    this.checkIn = checkIn;
    this.checkOut = checkOut;
    Object.freeze(this);
  }

  isValid() {
    return this.checkOut > this.checkIn;
  }

  // Two stays overlap when they share at least one night.
  overlaps(other) {
    return this.checkIn < other.checkOut && other.checkIn < this.checkOut;
  }
}

class Guest {
  constructor(name, email) {
    this.name = name;
    this.email = email;
    Object.freeze(this);
  }
}

// JavaScript compares objects by identity, so Room says what "the same room" means.
class Room {
  constructor(number, type) {
    this.number = number;
    this.type = type;
    Object.freeze(this);
  }

  equals(other) {
    return this.number === other.number && this.type === other.type;
  }
}

const ReservationStatus = Object.freeze({ CONFIRMED: "Confirmed", CANCELLED: "Cancelled" });

class Reservation {
  constructor(id, guest, room, stay) {
    this.id = id;
    this.guest = guest;
    this.room = room;
    this.stay = stay;
    this.status = ReservationStatus.CONFIRMED;
  }

  // A reservation blocks a request when it is still Confirmed for the same room and shares a night.
  blocks(room, stay) {
    return this.status === ReservationStatus.CONFIRMED && this.room.equals(room) && this.stay.overlaps(stay);
  }

  cancel() {
    if (this.status === ReservationStatus.CANCELLED) return false;
    this.status = ReservationStatus.CANCELLED;
    return true;
  }
}

// Keeps reservations in a list. A later practice replaces it with a database.
class ReservationStore {
  #rows = [];

  count() {
    return this.#rows.length;
  }

  hasOverlap(room, stay) {
    return this.#rows.some((row) => row.blocks(room, stay));
  }

  save(reservation) {
    this.#rows.push(reservation);
  }

  find(reservationId) {
    return this.#rows.find((row) => row.id === reservationId) ?? null;
  }

  countConfirmed(room, stay) {
    return this.#rows.filter((row) => row.blocks(room, stay)).length;
  }
}

// Simulated: sends nothing and needs no network. P04 moves this dependency behind an interface.
class EmailSender {
  sent = 0;

  sendConfirmation(reservation) {
    this.sent += 1;
  }
}

class BookingResult {
  constructor(outcome, reservationId = null) {
    this.outcome = outcome;
    this.reservationId = reservationId;
  }

  toString() {
    return this.reservationId === null ? this.outcome : `${this.outcome} ${this.reservationId}`;
  }
}

class BookingService {
  constructor(rooms, store, email, slowStepMs = 0) {
    this.rooms = rooms;
    this.store = store;
    this.email = email;
    this.slowStepMs = slowStepMs;
  }

  findFreeRooms(stay) {
    return this.rooms.filter((room) => !this.store.hasOverlap(room, stay));
  }

  async reserve(guest, room, stay) {
    if (!stay.isValid()) return new BookingResult("InvalidDates");
    if (this.store.hasOverlap(room, stay)) return new BookingResult("Unavailable");

    await sleep(this.slowStepMs); // 0 normally; the race demo makes this step slow

    const reservation = new Reservation(`R${101 + this.store.count()}`, guest, room, stay);
    this.store.save(reservation);
    this.email.sendConfirmation(reservation);
    return new BookingResult("Accepted", reservation.id);
  }

  cancel(reservationId) {
    const reservation = this.store.find(reservationId);
    return reservation !== null && reservation.cancel();
  }
}

const R7 = new Room("R7", "Standard");
const R8 = new Room("R8", "Deluxe");
const MAYA = new Guest("Maya", "maya@example.com");
const OMAR = new Guest("Omar", "omar@example.com");
const NORA = new Guest("Nora", "nora@example.com");

const nov = (checkIn, checkOut) =>
  new DateRange(`2026-11-${String(checkIn).padStart(2, "0")}`, `2026-11-${String(checkOut).padStart(2, "0")}`);

const names = (rooms) => rooms.map((room) => room.number).join(", ");

async function runDemo() {
  const store = new ReservationStore();
  const email = new EmailSender();
  const service = new BookingService([R7, R8], store, email);

  console.log(`Free rooms 12-14 Nov: ${names(service.findFreeRooms(nov(12, 14)))}`);
  console.log(`Maya books R7 12-14 Nov: ${await service.reserve(MAYA, R7, nov(12, 14))}`);
  console.log(`Omar books R7 13-15 Nov: ${await service.reserve(OMAR, R7, nov(13, 15))}`);
  console.log(`Nora books R7 14-16 Nov: ${await service.reserve(NORA, R7, nov(14, 16))}`);
  console.log(`Omar books R8 15-15 Nov: ${await service.reserve(OMAR, R8, nov(15, 15))}`);
  console.log(`Free rooms 12-14 Nov: ${names(service.findFreeRooms(nov(12, 14)))}`);
  console.log(`Maya cancels R101: ${service.cancel("R101")}`);
  console.log(`Free rooms 12-14 Nov: ${names(service.findFreeRooms(nov(12, 14)))}`);
  console.log(`Confirmation emails sent: ${email.sent}`);
}

async function runRace() {
  const store = new ReservationStore();
  // Each request now spends half a second between checking and saving.
  const service = new BookingService([R7, R8], store, new EmailSender(), 500);
  const stay = nov(12, 14);

  console.log("Maya and Omar both book R7 for 12-14 Nov at the same moment...");
  const mayaRequest = service.reserve(MAYA, R7, stay);
  await sleep(100); // Omar clicks a moment after Maya
  const omarRequest = service.reserve(OMAR, R7, stay);
  const [maya, omar] = await Promise.all([mayaRequest, omarRequest]);

  console.log(`Maya: ${maya}`);
  console.log(`Omar: ${omar}`);
  const confirmed = store.countConfirmed(R7, stay);
  console.log(`Confirmed reservations for R7 on 12-14 Nov: ${confirmed}`);
  console.log(confirmed > 1
    ? "Double booking! Both requests checked before either one saved."
    : "Only one guest has R7.");
}

await (process.argv.includes("--race") ? runRace() : runDemo());
