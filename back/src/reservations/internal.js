import { DateRange, Guest, Reservation } from "./domain.js";
import { OverlapRejected } from "./errors.js";
import { Room } from "../rooms/index.js";

const plain = (reservation) => ({
  id: reservation.id,
  guestName: reservation.guest.name,
  guestEmail: reservation.guest.email,
  roomNumber: reservation.room.number,
  roomType: reservation.room.type,
  checkIn: reservation.stay.checkIn,
  checkOut: reservation.stay.checkOut,
  status: reservation.status,
});

// Keeps reservations in a list. Lost when the program stops.
export class InMemoryReservationStore {
  #rows = [];
  #next = 101;
  #refundTasks = new Map();

  nextReservationId() {
    return `R${this.#next++}`;
  }

  count() {
    return this.#rows.length;
  }

  hasOverlap(room, stay) {
    return this.#rows.some((row) => row.blocks(room, stay));
  }

  // The check and the push happen with no await in between, so nothing can slip in: this is the list store's "lock".
  save(reservation) {
    if (this.#rows.some((row) => row.blocks(reservation.room, reservation.stay))) throw new OverlapRejected();
    this.#rows.push(reservation);
  }

  update(reservation) {
    // The object in the list is the same object that was changed: nothing to write.
  }

  find(reservationId) {
    return this.#rows.find((row) => row.id === reservationId) ?? null;
  }

  view(reservationId) {
    const reservation = this.find(reservationId);
    return reservation === null ? null : plain(reservation);
  }

  countConfirmed(room, stay) {
    return this.#rows.filter((row) => row.blocks(room, stay)).length;
  }

  addRefundTask(reservationId, reason) {
    if (!this.#refundTasks.has(reservationId)) {
      this.#refundTasks.set(reservationId, { reservationId, reason, createdAt: new Date().toISOString() });
    }
  }

  listRefundTasks() {
    return [...this.#refundTasks.values()];
  }
}

// Keeps reservations in PostgreSQL (tables in SQL-TODO.md). The first argument is a pool or, inside a
// transaction, one connection. A replica (optional) answers reads that may be a moment old.
export class PostgresReservationStore {
  #db;
  #replica;
  #onReplicaFallback;

  constructor(db, { replica = null, onReplicaFallback = () => {} } = {}) {
    this.#db = db;
    this.#replica = replica;
    this.#onReplicaFallback = onReplicaFallback;
  }

  // A read that may use the replica. If the replica cannot be reached, the primary answers instead.
  async #read(sql, params, useReplica) {
    if (useReplica && this.#replica) {
      try {
        return await this.#replica.query(sql, params);
      } catch (error) {
        this.#onReplicaFallback(error);
      }
    }
    return this.#db.query(sql, params);
  }

  async nextReservationId() {
    const { rows } = await this.#db.query("SELECT 'R' || nextval('reservation_id_seq') AS id");
    return rows[0].id;
  }

  async count() {
    const { rows } = await this.#db.query("SELECT count(*)::int AS n FROM reservations");
    return rows[0].n;
  }

  async hasOverlap(room, stay, { allowStale = false } = {}) {
    const { rows } = await this.#read(
      `SELECT EXISTS (
         SELECT 1 FROM reservations
         WHERE room_number = $1 AND status IN ('Pending', 'Confirmed')
           AND check_in < $3::date AND $2::date < check_out
       ) AS taken`,
      [room.number, stay.checkIn, stay.checkOut],
      allowStale,
    );
    return rows[0].taken;
  }

  // PostgreSQL itself refuses an overlapping save (exclusion constraint, error 23P01).
  async save(reservation) {
    try {
      await this.#db.query(
        `INSERT INTO reservations (id, guest_name, guest_email, room_number, check_in, check_out, status)
         VALUES ($1, $2, $3, $4, $5::date, $6::date, $7)`,
        [reservation.id, reservation.guest.name, reservation.guest.email, reservation.room.number,
          reservation.stay.checkIn, reservation.stay.checkOut, reservation.status],
      );
    } catch (error) {
      if (error.code === "23P01") throw new OverlapRejected();
      throw error;
    }
  }

  async update(reservation) {
    await this.#db.query("UPDATE reservations SET status = $2 WHERE id = $1", [reservation.id, reservation.status]);
  }

  async #row(reservationId, useReplica) {
    const { rows } = await this.#read(
      `SELECT r.id, r.guest_name, r.guest_email, r.room_number, rm.type AS room_type,
              r.check_in::text AS check_in, r.check_out::text AS check_out, r.status
       FROM reservations r JOIN rooms rm ON rm.number = r.room_number
       WHERE r.id = $1`,
      [reservationId],
      useReplica,
    );
    return rows[0] ?? null;
  }

  async find(reservationId) {
    const row = await this.#row(reservationId, false);
    if (row === null) return null;
    return new Reservation(
      row.id,
      new Guest(row.guest_name, row.guest_email),
      new Room(row.room_number, row.room_type),
      new DateRange(row.check_in, row.check_out),
      row.status,
    );
  }

  async view(reservationId, { fresh = false } = {}) {
    const row = await this.#row(reservationId, !fresh);
    if (row === null) return null;
    return {
      id: row.id, guestName: row.guest_name, guestEmail: row.guest_email,
      roomNumber: row.room_number, roomType: row.room_type,
      checkIn: row.check_in, checkOut: row.check_out, status: row.status,
    };
  }

  async countConfirmed(room, stay) {
    const { rows } = await this.#db.query(
      `SELECT count(*)::int AS n FROM reservations
       WHERE room_number = $1 AND status IN ('Pending', 'Confirmed')
         AND check_in < $3::date AND $2::date < check_out`,
      [room.number, stay.checkIn, stay.checkOut],
    );
    return rows[0].n;
  }

  async addRefundTask(reservationId, reason) {
    await this.#db.query(
      "INSERT INTO refund_tasks (reservation_id, reason) VALUES ($1, $2) ON CONFLICT (reservation_id) DO NOTHING",
      [reservationId, reason],
    );
  }

  async listRefundTasks() {
    const { rows } = await this.#db.query(
      "SELECT reservation_id, reason, created_at FROM refund_tasks ORDER BY created_at");
    return rows.map((row) => ({ reservationId: row.reservation_id, reason: row.reason, createdAt: row.created_at }));
  }
}
