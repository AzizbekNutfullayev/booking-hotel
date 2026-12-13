// Reservations: public contract. Owns the "one room, one night, at most one guest" rule.
export { BookingResult, BookingService, confirmationFor } from "./booking.js";
export { DateRange, Guest, Reservation, ReservationStatus } from "./domain.js";
export { OverlapRejected } from "./errors.js";

/**
 * ReservationStore contract (any object with this shape works; methods may also return promises):
 * @typedef {{
 *   count(): number,
 *   hasOverlap(room, stay): boolean,
 *   save(reservation): void,
 *   update(reservation): void,
 *   find(reservationId: string): object | null,
 *   countConfirmed(room, stay): number
 * }} ReservationStore
 */
