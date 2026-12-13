// JavaScript compares objects by identity, so Room says what "the same room" means.
export class Room {
  constructor(number, type) {
    this.number = number;
    this.type = type;
    Object.freeze(this);
  }

  equals(other) {
    return this.number === other.number && this.type === other.type;
  }
}

/**
 * RoomCatalog contract (any object with this shape works):
 * @typedef {{ listRooms(): Room[] }} RoomCatalog
 */
