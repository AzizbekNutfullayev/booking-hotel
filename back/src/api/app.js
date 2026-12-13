// The web layer. It sits outside the four modules and talks to them only through their public contracts.
import express from "express";

import { DateRange, Guest } from "../reservations/index.js";
import { NoCache } from "./cache.js";

const byNumber = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const WRITE_WINDOW_SECONDS = 5; // after a write, this guest reads the primary for 5 seconds

function isRealDate(text) {
  return typeof text === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(text)
    && !Number.isNaN(Date.parse(text))
    && new Date(text).toISOString().slice(0, 10) === text;
}

const isText = (value) => typeof value === "string" && value.trim() !== "";
const problem = (res, status, error, message) => res.status(status).json({ error, message });

function cookieValue(req, name) {
  const header = req.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

// ReadYourWrites: a guest who has just written reads the primary, because the replica may be a moment behind.
function wroteRecently(req) {
  const stamp = Number(cookieValue(req, "hotel-wrote-at"));
  return Number.isFinite(stamp) && stamp > 0 && Date.now() - stamp < WRITE_WINDOW_SECONDS * 1000;
}

function markWrite(res) {
  res.append("Set-Cookie", `hotel-wrote-at=${Date.now()}; Path=/; Max-Age=${WRITE_WINDOW_SECONDS}; SameSite=Lax`);
}

// extras: { cache, statsProvider, listRefundTasks, specialRequests } are optional parts added by later practices.
export function createApp({ service, catalog, openApiPath, cache = new NoCache(), statsProvider = null,
  listRefundTasks = null, specialRequests = null }) {
  const app = express();
  app.use(express.json());

  app.get("/openapi.yaml", (req, res) => {
    res.type("application/yaml").sendFile(openApiPath);
  });

  // 1. Search: which rooms are free for these nights? Cache-aside, then paged with limit and after.
  app.get("/rooms/available", async (req, res) => {
    const { checkIn, checkOut, after } = req.query;
    if (!isRealDate(checkIn) || !isRealDate(checkOut)) {
      return problem(res, 400, "InvalidDates", "checkIn and checkOut must be dates like 2026-11-12");
    }
    const stay = new DateRange(checkIn, checkOut);
    if (!stay.isValid()) return problem(res, 400, "InvalidDates", "checkOut must be after checkIn");

    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return problem(res, 400, "InvalidLimit", "limit must be a whole number from 1 to 100");
    }

    let free = await cache.get(checkIn, checkOut);
    if (free === null) {
      free = (await service.findFreeRooms(stay))
        .map((room) => ({ number: room.number, type: room.type }))
        .sort((a, b) => byNumber(a.number, b.number));
      await cache.set(checkIn, checkOut, free);
    }
    const rest = free.filter((room) => after === undefined || byNumber(room.number, String(after)) > 0);
    const page = rest.slice(0, limit);
    res.json({ rooms: page, next: rest.length > limit ? page[page.length - 1].number : null });
  });

  // 2. Book a room. A client that got no answer can send the same Idempotency-Key again.
  app.post("/reservations", async (req, res) => {
    const body = req.body ?? {};
    if (!isText(body.guestName) || !isText(body.guestEmail) || !isText(body.roomNumber)) {
      return problem(res, 400, "InvalidRequest", "guestName, guestEmail and roomNumber are required");
    }
    if (!isRealDate(body.checkIn) || !isRealDate(body.checkOut)) {
      return problem(res, 400, "InvalidDates", "checkIn and checkOut must be dates like 2026-11-12");
    }
    const room = (await catalog.listRooms()).find((candidate) => candidate.number === body.roomNumber);
    if (!room) return problem(res, 404, "UnknownRoom", `There is no room ${body.roomNumber}`);

    const result = await service.reserve(
      new Guest(body.guestName, body.guestEmail), room, new DateRange(body.checkIn, body.checkOut),
      { idempotencyKey: req.get("Idempotency-Key") ?? null });

    if (result.outcome === "Accepted") {
      if (!result.replayed) await cache.invalidate();
      markWrite(res);
      return res.status(201).location(`/reservations/${result.reservationId}`)
        .json({ id: result.reservationId, status: "Confirmed" });
    }
    if (result.outcome === "Unavailable") {
      return problem(res, 409, "Unavailable", "The room is taken for at least one of these nights");
    }
    if (result.outcome === "KeyReused") {
      return problem(res, 422, "KeyReused", "This Idempotency-Key was already used for a different booking");
    }
    if (result.outcome === "PaymentDeclined") {
      return problem(res, 402, "PaymentDeclined", "The deposit was declined, so the room was released");
    }
    return problem(res, 400, "InvalidDates", "checkOut must be after checkIn");
  });

  // 3. Look at one reservation. A guest who wrote in the last 5 seconds reads the primary.
  app.get("/reservations/:id", async (req, res) => {
    const view = await service.view(req.params.id, { fresh: wroteRecently(req) });
    res.set("Cache-Control", "no-store");
    if (view === null) return problem(res, 404, "NotFound", "No reservation with this id");
    return res.json(view);
  });

  // 4. Cancel a reservation. 404 when it does not exist or is already cancelled.
  app.delete("/reservations/:id", async (req, res) => {
    if (await service.cancel(req.params.id)) {
      await cache.invalidate();
      markWrite(res);
      return res.status(204).end();
    }
    return problem(res, 404, "NotFound", "No active reservation with this id");
  });

  if (specialRequests) {
    app.post("/reservations/:id/special-request", async (req, res) => {
      const outcome = await specialRequests.submit(req.params.id, req.body ?? {});
      if (outcome.status === "notfound") return problem(res, 404, "NotFound", "No reservation with this id");
      if (outcome.status === "invalid") return problem(res, 400, "InvalidRequest", outcome.message);
      if (outcome.status === "stale") return problem(res, 422, "Stale", "This edit is older than what the server has");
      if (outcome.status === "clash") return res.status(409).json({ error: "Clash", clashId: outcome.clashId });
      return res.json({ accepted: true, vector: outcome.vector });
    });
  }

  if (statsProvider) {
    app.get("/stats", async (req, res) => res.json(await statsProvider()));
  }
  if (listRefundTasks) {
    app.get("/refund-tasks", async (req, res) => res.json(await listRefundTasks()));
  }

  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return problem(res, 400, "InvalidJson", "The body is not valid JSON");
    console.error(err);
    return problem(res, 500, "ServerError", "Something went wrong");
  });

  return app;
}
