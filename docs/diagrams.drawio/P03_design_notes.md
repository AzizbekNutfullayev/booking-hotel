# P03 design notes

## Why design before code
Without a design the "is the room taken?" check gets written twice, once for the website and once for the front desk. When the hotel changes the rule, one copy gets forgotten and the two screens give different answers for the same room. With a design the check lives in one place, `DateRange.overlaps()`, and both screens call it.

## Where the methods live
- `DateRange.overlaps(other)`: it needs only two pairs of dates, which `DateRange` already has.
- `Reservation.blocks(room, stay)`: only the reservation knows its own status, room and dates.
- `Reservation.cancel()`: cancelling changes the reservation's own status.
- `ReservationStore.has_overlap(room, stay)`: only the store can see all reservations.
- `BookingService.reserve(...)`: it does the steps in the right order: validate, check, save, email, answer.

## Prediction
Nora books R7 14–16 Nov: **Accepted R102**. Her stay starts on the day Maya leaves (14), so they share no night. Id R102 because Maya's R101 is already saved. (Omar's request was refused, so nothing was saved for him.)

## Activity traces
Each trace follows the two decisions: "check-out after check-in?" and "any Confirmed reservation shares a night?"

- **Omar, R7, 13–15 Nov**: check-out after check-in? Yes. Shares a night with a Confirmed reservation? Yes, the night of 13 (Maya). Ends at **Unavailable**, nothing saved.
- **Nora, R7, 14–16 Nov**: check-out after check-in? Yes. Shares a night? No (Maya's nights are 12 and 13). Saves R102, sends the email, ends at **Accepted R102**.
- **Omar, R8, 15–15 Nov**: check-out after check-in? No. Ends at the first decision with **InvalidDates**, nothing saved.

## The race
Output of `python P03_step7_hotel_booking.py --race`:

```
Maya and Omar both book R7 for 12-14 Nov at the same moment...
Maya: Accepted R101
Omar: Accepted R102
Confirmed reservations for R7 on 12-14 Nov: 2
Double booking! Both requests checked before either one saved.
```

What went wrong: `reserve` first checks for a clash and only later saves. In the half second between the two, Omar's request also checked, saw R7 still free, and was accepted. Each request was correct on its own, but together they broke the rule "one room, one night, at most one guest". The fix needs the check and the save to be one step that nothing can interrupt (P09).
