# Requirements: hotel booking app, version 1

Stays are half-open: the check-in day counts, the check-out day does not.
Not in version 1: prices, payments, invoices, login, room cleaning.

## R1 · Search
A guest or receptionist can list the rooms that are free for given dates.
Check: empty hotel, 12–14 November → R7, R8.
Proof: Free rooms 12-14 Nov: R7, R8

## R2 · Book
A guest or receptionist can book a free room. The app answers with a reservation id.
Check: Maya books R7 for 12–14 November → Accepted R101.
Proof: Maya books R7 12-14 Nov: Accepted R101

## R3 · No clashes
A room never has two Confirmed reservations for the same night. The check-out day must be after the check-in day.
Checks:
- Maya has R7 12–14. Omar asks for R7 13–15 → Unavailable (both need the night of 13).
- Nora asks for R7 14–16 → Accepted (no shared night).
- Omar asks for R8 15–15 → InvalidDates.
Proof: Omar books R7 13-15 Nov: Unavailable
Proof: Nora books R7 14-16 Nov: Accepted R102
Proof: Omar books R8 15-15 Nov: InvalidDates

## R4 · Cancel
A reservation can be cancelled. It is kept as Cancelled and no longer blocks the room.
Check: Maya cancels R101 → R7 is free again for 12–14 November.
Proof: Maya cancels R101: True
Proof: Free rooms 12-14 Nov: R7, R8

## R5 · View
A reservation can be found by its id.
Check: R101 → Maya, R7, 12–14 November, Confirmed.
Proof: not shown by the demo output. In the code, `ReservationStore.find("R101")` returns the reservation (status `Confirmed` until it is cancelled).
