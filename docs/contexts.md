# Contexts

## Words
Taken from R1–R5 and the P03 code (I do not have R6, so any word from it is missing):
Guest, Room, Room number, Room type, Stay, Check-in, Check-out, Night, Reservation, Reservation id, Status, Confirmed, Cancelled, Free, Unavailable, InvalidDates, Overlap, Search, Book, Cancel, Deposit, Paid, Refund, Confirmation email, Sent.

## The four contexts

### Rooms
Knows which rooms exist, their type, and whether a room can be sold at all (for example, closed for repairs).
Words: Room, Room number, Room type, Catalog, Out of service.

### Reservations
Knows who stays in which room on which nights, and whether that reservation is still alive. It owns the "one room, one night, at most one guest" rule.
Words: Guest, Stay, Night, Reservation, Reservation id, Confirmed, Cancelled, Overlap, Unavailable, InvalidDates.

### Payments
Knows about money: the deposit for a booking and the refund when it is cancelled.
Words: Deposit, Amount, Paid, Declined, Refund.

### Notifications
Knows how to tell a guest something (email now, SMS later). It does not know the booking rules.
Words: Confirmation email, Message, Sent, Failed, Channel.

## Same word, different meaning
| Word | In one context | In another |
|---|---|---|
| Room | Rooms: a real room with a type and a state (open / closed) | Reservations: only a room number the reservation points to |
| Cancel | Reservations: change the status to Cancelled; the row stays | Payments: give the deposit back (a refund). Notifications: send a "cancelled" message |
| Confirmed / Paid / Sent | Reservations: Confirmed means the room is held for the guest | Payments: Paid means the money arrived. Notifications: Sent means the email left. Three different facts about one booking |

## Rule owners
| # | Rule | Owner | Why |
|---|---|---|---|
| 1 | Check-out must be after check-in; nights are half-open | Reservations | It is about stays, which Reservations owns |
| 2 | A room never has two Confirmed reservations for the same night (the booking rule) | Reservations | Only Reservations sees every reservation |
| 3 | A room exists and has a type | Rooms | It is the catalog |
| 4 | A room closed for repairs cannot be sold | Rooms | Only Rooms knows the room's state |
| 5 | Cancelling keeps the reservation and frees the room | Reservations | It changes the reservation's own status |
| 6 | A deposit is taken with every booking | Payments | It is about money |
| 7 | A cancelled booking gets its deposit back | Payments | Reservations says "cancelled"; how to refund is Payments' job |
| 8 | A confirmation goes to the guest after a booking | Notifications | How and when to send is its job; Reservations only announces the booking |

> Note: the lesson mentions "eight rule cards" that I do not have. Rules 1, 2, 5 come from R1–R5; 3, 4, 6, 7, 8 follow the examples in the P05 text (repairs, deposit, email). Swap them for your own cards if they differ.

## Context map (text instead of the draw.io page)
```
Rooms  <---- (question)  ----  Reservations  ---- (question) ---->  Payments
                                     |
                                (event)
                                     v
                               Notifications
```
Reservations is in the middle: it asks the others and announces events. Rooms, Payments and Notifications never call Reservations.

## Between contexts
| From → To | Kind | What crosses | Fields |
|---|---|---|---|
| Reservations → Rooms | Question: "Is this room open for sale?" | Room number in, yes/no out | in: `roomNumber`; out: `isOpen`, `roomType` |
| Reservations → Rooms | Question: "Which rooms exist?" (for search) | List of rooms | out: list of `roomNumber`, `roomType` |
| Reservations → Payments | Question: "Take the deposit" | Money request, answer Paid / Declined | in: `reservationId`, `amount`, `guestEmail`; out: `outcome` |
| Reservations → Payments | Event: `BookingCancelled` | Tells Payments to refund | `reservationId` |
| Reservations → Notifications | Event: `BookingConfirmed` | Facts for the email, not the whole Reservation object | `reservationId`, `guestName`, `guestEmail`, `roomNumber`, `checkIn`, `checkOut` |
| Reservations → Notifications | Event: `BookingCancelled` | Facts for the "cancelled" message | `reservationId`, `guestName`, `guestEmail` |

Rule of the borders: only simple data crosses, never another context's internal classes. Notifications must not need the `Reservation` class to do its job.
