// The 8 behaviour tests. Only the imports and the fake sender know about the module layout.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { BookingService, DateRange, Guest } from "../src/reservations/index.js";
import { InMemoryReservationStore } from "../src/reservations/internal.js";
import { Room } from "../src/rooms/index.js";
import { InMemoryRoomCatalog } from "../src/rooms/internal.js";

const R7 = new Room("R7", "Standard");
const R8 = new Room("R8", "Deluxe");
const MAYA = new Guest("Maya", "maya@example.com");
const OMAR = new Guest("Omar", "omar@example.com");
const NORA = new Guest("Nora", "nora@example.com");

const nov = (checkIn, checkOut) =>
  new DateRange(`2026-11-${String(checkIn).padStart(2, "0")}`, `2026-11-${String(checkOut).padStart(2, "0")}`);

class FakeSender {
  confirmations = [];

  sendConfirmation(confirmation) {
    this.confirmations.push(confirmation);
  }
}

describe("BookingService", () => {
  let sender;
  let service;

  beforeEach(() => {
    sender = new FakeSender();
    service = new BookingService(new InMemoryRoomCatalog([R7, R8]), new InMemoryReservationStore(), sender);
  });

  test("an empty hotel has all rooms free", async () => {
    assert.deepEqual(await service.findFreeRooms(nov(12, 14)), [R7, R8]);
  });

  test("booking a free room is accepted with an id", async () => {
    assert.equal(String(await service.reserve(MAYA, R7, nov(12, 14))), "Accepted R101");
  });

  test("an overlapping stay is unavailable", async () => {
    await service.reserve(MAYA, R7, nov(12, 14));
    assert.equal(String(await service.reserve(OMAR, R7, nov(13, 15))), "Unavailable");
  });

  test("a stay starting on check-out day is accepted", async () => {
    await service.reserve(MAYA, R7, nov(12, 14));
    assert.equal(String(await service.reserve(NORA, R7, nov(14, 16))), "Accepted R102");
  });

  test("check-out not after check-in is invalid and saves nothing", async () => {
    assert.equal(String(await service.reserve(OMAR, R8, nov(15, 15))), "InvalidDates");
    assert.deepEqual(await service.findFreeRooms(nov(15, 16)), [R7, R8]);
  });

  test("cancelling frees the room", async () => {
    await service.reserve(MAYA, R7, nov(12, 14));
    assert.equal(await service.cancel("R101"), true);
    assert.deepEqual(await service.findFreeRooms(nov(12, 14)), [R7, R8]);
  });

  test("cancelling an unknown reservation is false", async () => {
    assert.equal(await service.cancel("R999"), false);
  });

  test("a confirmation is sent only for accepted bookings", async () => {
    await service.reserve(MAYA, R7, nov(12, 14));
    await service.reserve(OMAR, R7, nov(13, 15));
    assert.equal(sender.confirmations.length, 1);
    assert.equal(sender.confirmations[0].reservationId, "R101");
  });
});
