# API check: seven requests and their answers

Run on Node 22 with the in-memory stores (no `DATABASE_URL`). Commands are for `curl.exe` on Windows; on Linux/macOS use `curl`.
Start the app first: `npm start` (listens on http://localhost:5080).

| # | Request | Answer |
|---|---|---|
| 1 | `curl.exe -i "http://localhost:5080/rooms/available?checkIn=2026-11-12&checkOut=2026-11-14"` | `200` `{"rooms":[{"number":"R7","type":"Standard"},{"number":"R8","type":"Deluxe"}],"next":null}` |
| 2 | `curl.exe -i -X POST http://localhost:5080/reservations -H "Content-Type: application/json" -d "@docs/requests/maya-r7.json"` | `201` `Location: /reservations/R101` `{"id":"R101","status":"Confirmed"}` |
| 3 | the same, with `docs/requests/omar-r7.json` | `409` `{"error":"Unavailable",...}` |
| 4 | the same, with `docs/requests/omar-r8.json` | `400` `{"error":"InvalidDates",...}` |
| 5 | request 1 again | `200` `{"rooms":[{"number":"R8","type":"Deluxe"}],"next":null}` (R7 is taken) |
| 6 | `curl.exe -i -X DELETE http://localhost:5080/reservations/R101` | `204` |
| 7 | request 6 again | `404` `{"error":"NotFound",...}` |

Extra: `/openapi.yaml` answers `200 application/yaml`. Paging: `...&limit=1` returns R7 with `"next":"R7"`; adding `&after=R7` returns R8 with `"next":null`.

## Not checked by me
The step "restart the app, Maya's booking is still there" needs PostgreSQL. It has to be done on your laptop:
1. `docker compose up -d --wait` (after you wrote `db/init.sql`).
2. Start the app with the database: PowerShell `$env:DATABASE_URL="postgres://hotel:hotel@localhost:5432/hotel"; npm start`.
3. Run requests 1–2, stop the app (Ctrl+C), start it again the same way.
4. Request 1 must now answer with only R8 free: Maya's booking is still there.
