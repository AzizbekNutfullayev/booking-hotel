export class InMemoryRoomCatalog {
  #rooms;

  constructor(rooms) {
    this.#rooms = [...rooms];
  }

  listRooms() {
    return [...this.#rooms];
  }
}
