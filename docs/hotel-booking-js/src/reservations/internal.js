// Keeps reservations in a list. A later practice replaces it with a database.
export class InMemoryReservationStore {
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
