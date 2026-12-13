# Where each practice lives, and how to check it

"Checked here" means I ran it against a real PostgreSQL 16, Redis 7 and the code in this folder.
Everything else is NOT checked. Docker and your PostgreSQL 17 / pgAdmin were not available to me.

| Practice | Code | How to see it | Checked here |
|---|---|---|---|
| P06 modules | `back/src/<module>/index.js` (contract) + `internal.js`; `test/architecture.test.js` | `npm test` | yes |
| P07 API + PostgreSQL | `src/api/app.js`, `PostgresReservationStore`, `docs/openapi.yaml` | curl the 3 endpoints | yes |
| P08 cache | `src/api/cache.js`, `GET /stats` | 5 searches -> `/stats`: 1 miss, 4 hits, 2 database queries | yes (Redis) |
| P08 stale result + invalidation | `app.js` calls `cache.invalidate()` after book/cancel | search, book, search again | yes |
| P09 race | `no_double_booking` in `db/init.sql`, `OverlapRejected`, `reservation_id_seq` | `HOTEL_SLOW_STEP=500`, two parallel POSTs -> 201 and 409 | yes |
| P10 queue | `QueuedNotificationSender` (bounded, 4 counters), drain on shutdown | `EMAIL_DELAY_MS=1000`, burst, `/stats` | tests only (in memory) |
| P11 idempotency | `idempotency_keys`, `PostgresUnitOfWork.runWithKey`, front `retry.js` | same `Idempotency-Key` twice -> same id; other booking -> 422 | yes (also two at the same moment) |
| P12 replica | `REPLICA_URL`, `hotel-wrote-at` cookie in `app.js` | pause replay on the replica: no cookie -> 404, cookie -> 200 | yes (real standby) |
| P12b two-phase commit | `src/coordination/twoPhase.js`, `two_phase_decisions` | `CRASH_AT=prepare`, restart: recovery commits | yes |
| P12c outbox + relay + email service | `src/notifications/outbox.js` | book in saga mode, `/stats` shows published and sent | yes |
| P12c saga | `src/coordination/saga.js`, `card-company/server.js` | email with "decline" -> 402 and room released; `CRASH_AT=charge` + restart | yes |
| P12c refund in-tray | `afterCancel`, `GET /refund-tasks` | guest email with "norefund", cancel | yes |
| P12c version vector | `src/coordination/specialRequests.js` | 3 POSTs: 200, 422, 409 | yes |

## Bugs found while checking (already fixed)
- A replica that stopped made the whole app crash (an idle `pg` connection emitted an unhandled "error"). Every pool now has a handler.
- Ids are not reset by `TRUNCATE`: after tests the next id is not R101. Use the id from the answer.

## Not covered
- The numbers in the lessons ("19, 22, 26, 30, 34, 48 green checks") are the course's. Here: 28 tests.
- `docker-compose.yml` was not run. The streaming replica was only tried with PostgreSQL's own `pg_basebackup`, not with Docker.
- No draw.io diagrams, and ADR/analysis documents are yours to write (that is the point of the practices).
- In saga mode the `Idempotency-Key` is not used (the charge key is the reservation id).
