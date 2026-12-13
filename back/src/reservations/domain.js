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

    nights() {
        return Math.round((Date.parse(this.checkOut) - Date.parse(this.checkIn)) / 86);
    }
}

export class Guest {
    constructor(name, email) {
        this.name = name;
        this.email = email;
        Object.freeze(this);
    }
}

// Pending: the room is held while the deposit is being taken (P12c). Pending and Confirmed both block the room.
export const ReservationStatus = Object.freeze({
    PENDING: "Pending",
    CONFIRMED: "Confirmed",
    CANCELLED: "Cancelled",
});

export class Reservation {
    constructor(id, guest, room, stay, status = ReservationStatus.CONFIRMED) {
        this.id = id;
        this.guest = guest;
        this.room = room;
        this.stay = stay;
        this.status = status;
    }

    // A reservation blocks a request when it is still alive (Pending or Confirmed) for the same room and shares a night.
    blocks(room, stay) {
        const alive = this.status === ReservationStatus.CONFIRMED || this.status === ReservationStatus.PENDING;
        return alive && this.room.equals(room) && this.stay.overlaps(stay);
    }

    cancel() {
        if (this.status === ReservationStatus.CANCELLED) return false;
        this.status = ReservationStatus.CANCELLED;
        return true;
    }
}