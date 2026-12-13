// Notifications: public contract. It never depends on Reservations.

// Notifications' own message: plain facts, not the Reservation class.
export class Confirmation {
  constructor({ reservationId, guestName, guestEmail, roomNumber, checkIn, checkOut }) {
    this.reservationId = reservationId;
    this.guestName = guestName;
    this.guestEmail = guestEmail;
    this.roomNumber = roomNumber;
    this.checkIn = checkIn;
    this.checkOut = checkOut;
    Object.freeze(this);
  }
}

/**
 * NotificationSender contract (any object with this shape works):
 * @typedef {{ sendConfirmation(confirmation: Confirmation): void }} NotificationSender
 */
