// The 4 API tests, through a real HTTP server on a free port. In-memory stores: no database needed.
import assert from "node:assert/strict";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createApp } from "../src/api/app.js";
import { EmailNotificationSender } from "../src/notifications/internal.js";
import { BookingService } from "../src/reservations/index.js";
import { InMemoryReservationStore } from "../src/reservations/internal.js";
import { Room } from "../src/rooms/index.js";
import { InMemoryRoomCatalog } from "../src/rooms/internal.js";

const OPENAPI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "openapi.yaml");

const maya = { guestName: "Maya", guestEmail: "maya@example.com", roomNumber: "R7", checkIn: "2026-11-12", checkOut: "2026-11-14" };

describe("HTTP API", () => {
  let server;
  let base;

  before(async () => {
    const catalog = new InMemoryRoomCatalog([new Room("R7", "Standard"), new Room("R8", "Deluxe")]);
    const service = new BookingService(catalog, new InMemoryReservationStore(), new EmailNotificationSender());
    server = createApp({ service, catalog, openApiPath: OPENAPI }).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://localhost:${server.address().port}`;
  });

  after(() => server.close());

  const post = (body) => fetch(`${base}/reservations`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  test("search answers 200 with the free rooms", async () => {
    const response = await fetch(`${base}/rooms/available?checkIn=2026-11-12&checkOut=2026-11-14`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.rooms.map((room) => room.number), ["R7", "R8"]);
    assert.equal(body.next, null);
  });

  test("booking answers 201, and the same room again answers 409", async () => {
    const first = await post({ ...maya, roomNumber: "R8" });
    assert.equal(first.status, 201);
    assert.equal((await first.json()).id, "R101");
    const clash = await post({ ...maya, guestName: "Omar", roomNumber: "R8", checkIn: "2026-11-13", checkOut: "2026-11-15" });
    assert.equal(clash.status, 409);
  });

  test("a check-out that is not after check-in answers 400", async () => {
    const response = await post({ ...maya, checkIn: "2026-11-15", checkOut: "2026-11-15" });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "InvalidDates");
  });

  test("cancelling answers 204, and cancelling again answers 404", async () => {
    assert.equal((await fetch(`${base}/reservations/R101`, { method: "DELETE" })).status, 204);
    assert.equal((await fetch(`${base}/reservations/R101`, { method: "DELETE" })).status, 404);
  });
});
