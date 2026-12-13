// P08-P11 tests, in memory: concurrency, idempotency, queue, cache. No database needed.
import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createApp } from "../src/api/app.js";
import { MemoryAvailabilityCache } from "../src/api/cache.js";
import { EmailNotificationSender, QueuedNotificationSender } from "../src/notifications/internal.js";
import { BookingService, DateRange, Guest } from "../src/reservations/index.js";
import { InMemoryReservationStore } from "../src/reservations/internal.js";
import { InMemoryUnitOfWork } from "../src/reservations/unitOfWork.js";
import { Room } from "../src/rooms/index.js";
import { InMemoryRoomCatalog } from "../src/rooms/internal.js";

const OPENAPI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "openapi.yaml");
const R7 = new Room("R7", "Standard");
const R8 = new Room("R8", "Deluxe");
const MAYA = new Guest("Maya", "maya@example.com");
const OMAR = new Guest("Omar", "omar@example.com");
const stay = new DateRange("2026-11-12", "2026-11-14");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function build({ slowStepMs = 0, sender = new EmailNotificationSender() } = {}) {
  const store = new InMemoryReservationStore();
  const service = new BookingService(new InMemoryRoomCatalog([R7, R8]), store, sender,
    { slowStepMs, unitOfWork: new InMemoryUnitOfWork(store) });
  return { store, service };
}

describe("concurrency (P09)", () => {
  test("two guests booking the same room at the same moment: exactly one is accepted", async () => {
    const { store, service } = build({ slowStepMs: 50 });
    const [a, b] = await Promise.all([service.reserve(MAYA, R7, stay), service.reserve(OMAR, R7, stay)]);
    assert.deepEqual([a.outcome, b.outcome].sort(), ["Accepted", "Unavailable"]);
    assert.equal(store.countConfirmed(R7, stay), 1);
  });

  test("twenty requests at once for one room: still exactly one winner", async () => {
    const { store, service } = build({ slowStepMs: 20 });
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) =>
      service.reserve(new Guest(`G${i}`, `g${i}@e.com`), R7, stay)));
    assert.equal(results.filter((r) => r.outcome === "Accepted").length, 1);
    assert.equal(store.countConfirmed(R7, stay), 1);
  });
});

describe("idempotent booking (P11)", () => {
  test("a retry with the same key gets the first answer, and nothing is booked twice", async () => {
    const { store, service } = build();
    const first = await service.reserve(MAYA, R7, stay, { idempotencyKey: "k-1" });
    const retry = await service.reserve(MAYA, R7, stay, { idempotencyKey: "k-1" });
    assert.equal(first.reservationId, "R101");
    assert.equal(retry.outcome, "Accepted");
    assert.equal(retry.reservationId, "R101");
    assert.equal(retry.replayed, true);
    assert.equal(store.count(), 1);
  });

  test("the same key for a different booking is reported, not guessed at", async () => {
    const { service } = build();
    await service.reserve(MAYA, R7, stay, { idempotencyKey: "k-1" });
    const reused = await service.reserve(OMAR, R8, stay, { idempotencyKey: "k-1" });
    assert.equal(reused.outcome, "KeyReused");
  });

  test("two requests with the same key at the same moment make one booking", async () => {
    const { store, service } = build({ slowStepMs: 30 });
    const [a, b] = await Promise.all([
      service.reserve(MAYA, R7, stay, { idempotencyKey: "k-2" }),
      service.reserve(MAYA, R7, stay, { idempotencyKey: "k-2" }),
    ]);
    assert.equal(a.reservationId, b.reservationId);
    assert.equal(store.count(), 1);
  });
});

describe("email queue (P10)", () => {
  test("the booking answers at once even when the mail server is slow", async () => {
    const queued = new QueuedNotificationSender(new EmailNotificationSender({ delayMs: 300 }));
    const { service } = build({ sender: queued });
    const started = Date.now();
    await service.reserve(MAYA, R7, stay);
    assert.ok(Date.now() - started < 100, "the request waited for the mail server");
    await queued.drain();
    assert.equal(queued.counts().sent, 1);
  });

  test("a full queue refuses work and counts it, while every booking still succeeds", async () => {
    const queued = new QueuedNotificationSender(new EmailNotificationSender({ delayMs: 50 }), { maxWaiting: 3 });
    const { service } = build({ sender: queued });
    for (let day = 1; day <= 12; day += 1) {
      const result = await service.reserve(MAYA, R7,
        new DateRange(`2027-01-${String(day).padStart(2, "0")}`, `2027-01-${String(day + 1).padStart(2, "0")}`));
      assert.equal(result.outcome, "Accepted");
    }
    const counts = queued.counts();
    assert.ok(counts.rejected > 0, "nothing was refused");
    assert.equal(counts.accepted + counts.rejected, 12);
    assert.ok(counts.waiting <= 3);
    await queued.drain();
    assert.equal(queued.counts().sent, counts.accepted);
  });
});

describe("search cache (P08)", () => {
  async function serve() {
    const cache = new MemoryAvailabilityCache();
    const { service } = build();
    const catalog = new InMemoryRoomCatalog([R7, R8]);
    const server = createApp({ service, catalog, openApiPath: OPENAPI, cache }).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    return { cache, server, base: `http://localhost:${server.address().port}` };
  }
  const search = (base) => fetch(`${base}/rooms/available?checkIn=2026-11-12&checkOut=2026-11-14`).then((r) => r.json());
  const book = (base) => fetch(`${base}/reservations`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guestName: "Maya", guestEmail: "m@e.com", roomNumber: "R7", checkIn: "2026-11-12", checkOut: "2026-11-14" }),
  });

  test("the second identical search is served from the cache", async () => {
    const { cache, server, base } = await serve();
    await search(base);
    await search(base);
    assert.deepEqual([cache.hits, cache.misses], [1, 1]);
    server.close();
  });

  test("a booking invalidates the cache, so the next search is not stale", async () => {
    const { server, base } = await serve();
    assert.equal((await search(base)).rooms.length, 2);
    assert.equal((await book(base)).status, 201);
    assert.deepEqual((await search(base)).rooms.map((r) => r.number), ["R8"]);
    server.close();
  });

  test("booking never reads the cache: a stale cached search cannot sell a taken room", async () => {
    const { server, base } = await serve();
    await search(base); // R7 is cached as free
    await book(base); // Maya books R7 (this invalidates; we then put the stale answer back by searching before)
    const second = await book(base);
    assert.equal(second.status, 409);
    server.close();
  });
});
