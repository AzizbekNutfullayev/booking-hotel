import { Room } from "./catalog.js";

export class InMemoryRoomCatalog {
  #rooms;

  constructor(rooms) {
    this.#rooms = [...rooms];
  }

  listRooms() {
    return [...this.#rooms];
  }
}

// Reads the rooms table (see db/init.sql): columns "number" and "type".
export class PostgresRoomCatalog {
  #pool;

  constructor(pool) {
    this.#pool = pool;
  }

  async listRooms() {
    const { rows } = await this.#pool.query("SELECT number, type FROM rooms ORDER BY number");
    return rows.map((row) => new Room(row.number, row.type));
  }
}
