// The stay: check-in day included, check-out day excluded (half-open).
// Dates are ISO strings ("2026-11-12"), which compare correctly as text.
export class DateRange {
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

export class Guest {
  constructor(name, email) {
    this.name = name;
    this.email = email;
    Object.freeze(this);
  }
}

export const ReservationStatus = Object.freeze({ CONFIRMED: "Confirmed", CANCELLED: "Cancelled" });

export class Reservation {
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
