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
