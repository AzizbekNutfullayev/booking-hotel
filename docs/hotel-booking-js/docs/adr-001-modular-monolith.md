# ADR-001: One program with four modules (modular monolith)

## Status
Accepted

## Context
The hotel app has four business areas: Rooms, Reservations, Payments, Notifications (see `contexts.md`). In the P04 version the rules were already separated by interfaces, but nothing stopped one area from reaching into another. Examples: `BookingService` could create the email sender directly, and the email sender could take the whole `Reservation` class.

## Decision
Keep one program, but put each area in its own module folder:
- Each module has a public contract in its `__init__.py` (for example `Room`, `Confirmation`, `NotificationSender`).
- Its working code lives in `internal.py` and other files, and other modules must not import it.
- Only `main.py` (the wiring) and the tests may name internal classes.
- Three automatic checks (`test_architecture.py`) fail when a border is crossed:
  1. no module imports another module's non-public code;
  2. Notifications never depends on Reservations;
  3. Reservations never names `EmailNotificationSender`.

## Why not separate services
Separate programs would add network calls, deployment and failure handling that the hotel does not need yet. Modules give most of the benefit (changes stay in one place) and can be split later because the contracts already exist.

## Consequences
- A change like "SMS as well as email" touches only Notifications.
- `Confirmation` duplicates a few fields of `Reservation`; this is the price of keeping Notifications independent.
- The checks only read import lines. They do not catch a module that gets a forbidden object passed in at run time.
- Payments exists as a contract and a simulation; nothing calls it yet.

## Not changed in P06
Behaviour: the 8 behaviour tests, the nine demo lines and the `--race` double booking are the same as before.
