# Capacity estimate (version 1)

These are assumptions and arithmetic, not measurements. Every number can be changed; the point is to know what the app must survive.

## Assumptions
- 40 rooms.
- Peak: 200 guests search within one minute (scenario S1), p95 response time ≤ 1 second.
- Each search checks every room, so the version 1 code asks the database once per room.
- Average stay 2 nights; rooms are full about 70% of the time.

## Requests
- Searches at peak: 200 / 60 s ≈ 3.3 searches per second.
- Database queries per search: 40 (one per room).
- Database queries at peak: 3.3 × 40 ≈ **133 queries per second**.
- Bookings and cancellations are far rarer than searches: assume 1 per second at the very most.

## Storage
- One reservation row ≈ 200 bytes.
- Bookings per year ≈ 40 rooms × 365 nights × 0.7 ÷ 2 nights ≈ 5,100.
- 5,100 × 200 bytes ≈ **1 MB per year**. Storage is not a problem for years.

## Bandwidth
- A search answer lists up to 40 rooms at about 60 bytes each ≈ 2.4 KB.
- 3.3 searches per second × 2.4 KB ≈ **8 KB per second**. Negligible.

## What this tells us
- The busiest part is search, because of the 40 queries each one makes.
- One application instance is enough for the load, but more than one instance may run (scenario: restarts, release), so the rule "one room, one night" cannot live only in one program's memory.

## To measure later
- [ ] Real p95 response time of one search against PostgreSQL.
- [ ] Real number of database queries per search (expected: 40).
