# P06 design notes (Node.js)

## Language
Node.js 18 or newer, plain JavaScript (ES modules), no packages to install. Tests use the built-in `node:test`.

```
npm test          # 8 behaviour tests + 3 border checks = 11 tests
npm start         # the demo (nine lines)
npm run race      # two guests, one room: the double booking
```

## Safety net (step 1)
Before moving code: the demo printed the nine expected lines and `npm run race` showed the double booking.
The P04 base is my reconstruction (I did not have the P04 text), so the 8 tests are my own list of behaviours from R1–R5.

## Modules (steps 2–5)
Each module's public contract is its `index.js`. Everything else inside the folder is internal.
- `src/rooms`: `Room` (contract); `InMemoryRoomCatalog` (internal)
- `src/notifications`: `Confirmation` (contract); `EmailNotificationSender` (internal)
- `src/payments`: `DepositRequest`, `PaymentResult` (contract); `SimulatedPaymentGateway` (internal)
- `src/reservations`: `BookingService`, `BookingResult`, `DateRange`, `Guest` (contract); `InMemoryReservationStore` (internal)
- `src/main.js` is the only app file that names internal classes.

JavaScript has no interfaces, so `RoomCatalog`, `ReservationStore`, `NotificationSender` and `PaymentGateway` are described in comments: any object with those methods works. `BookingService` awaits every call to them, so a database store can replace the list store later (P07).

## Border checks (step 6)
`test/architecture.test.js` reads the import lines of every file in a module:
1. a module may import another module only through its `index.js`;
2. Notifications never imports Reservations;
3. Reservations never names `EmailNotificationSender`.

## Breaking it on purpose (step 7)
I added `import { EmailNotificationSender } from "../notifications/internal.js"` to `src/reservations/booking.js`. Two checks went red:
```
1. modules only use each other's public contract (index.js)
   'reservations/booking.js imports notifications/internal.js'
3. Reservations never names the email sender
   'reservations/booking.js'
```
I reverted the change and all 11 tests were green again.

## Proof (step 8)
- 8 behaviour tests pass (only the imports and the fake sender are specific to the module layout).
- Demo: the same nine lines as P03.
- `npm run race`: still ends with "Double booking!" (P09 fixes it).
- ADR: `adr-001-modular-monolith.md`. No draw.io page was made: diagrams are skipped.

# P07 design notes

## What changed
- `BookingService.cancel` now also calls `store.update(reservation)`, because a database store must write the new status. The list store does nothing there.
- New web layer `src/api/app.js` (Express). It is outside the four modules and uses only their public contracts. `src/main.js` is still the only place that names internal classes.
- Three endpoints: `GET /rooms/available` (with `limit` and `after`), `POST /reservations`, `DELETE /reservations/:id`. Contract in `docs/openapi.yaml`, served at `/openapi.yaml`.
- `PostgresRoomCatalog` and `PostgresReservationStore` (plain SQL through `pg`). The booking rule did not change: still "check, then save", so the race is still possible.
- The wiring chooses the stores: PostgreSQL when `DATABASE_URL` is set, otherwise memory.

## How to run
```
npm test                      # 15 tests: 8 behaviour + 3 border + 4 API
npm start                     # http://localhost:5080 (in memory)
npm run race                  # still the double booking
node src/main.js --demo       # the nine lines
docker compose up -d --wait   # PostgreSQL (after you write db/init.sql)
$env:DATABASE_URL="postgres://hotel:hotel@localhost:5432/hotel"; npm start    # PowerShell
```

## What I verified, and what not
- Verified here: 15 tests pass, the seven requests in `api-check.md`, paging, `/openapi.yaml`, the demo and the race.
- NOT verified: the PostgreSQL stores and `docker-compose.yml`. Docker was not available where I worked, and `db/init.sql` is yours to write. Run the restart check at the end of `api-check.md` on your laptop.
- One known weak spot: `PostgresReservationStore` ids are `R` + (rows + 101). Two requests at the same moment can get the same id. P09 replaces this with a sequence.
