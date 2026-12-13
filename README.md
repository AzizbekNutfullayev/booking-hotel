# Hotel booking: P03 to P12c (Node.js + React)

```
hb/
├── back/            Node.js (Express) app: the four modules, API, deposits, outbox
├── front/           React + Vite screens
├── card-company/    a tiny fake "card company" (another company's system), for P12c
├── db/init.sql      ALL hotel tables + the R7/R8 rows      db/payments.sql  P12b only
├── docs/            requirements, contexts, API contract, PRACTICES.md (what to check in each practice)
└── docker-compose.yml   Redis (cache, broker) and optional PostgreSQL in Docker
```

## 1. Database (once)
In pgAdmin: create a database `hotel`, open its Query Tool, run `db/init.sql`.

## 2. Backend (Windows PowerShell)
```
cd back
npm install
npm test                                   # 28 tests, no database needed
$env:DATABASE_URL="postgres://postgres:PASSWORD@localhost:5432/hotel"
npm start                                  # http://localhost:5080
```
Without `DATABASE_URL` the app runs in memory (bookings are lost on restart).
`npm run race` and `node src/main.js --demo` still print the P03 lines (the race now ends with "Only one guest has R7.").

## 3. Frontend
```
cd front
npm install
npm run dev                                # http://localhost:5173  (it proxies /api to port 5080)
```

## 4. Switches (environment variables, all optional)
| Variable | Turns on |
|---|---|
| `REDIS_URL=redis://localhost:6379` | search cache (P08). Needs Redis: `docker compose up -d cache` |
| `HOTEL_SLOW_STEP=500` | makes every booking wait 0.5 s between check and save (to see the race) |
| `EMAIL_DELAY_MS=1000`, `QUEUE_MAX=10`, `QUEUE=off` | slow mail server, queue size, no queue (P10) |
| `REPLICA_URL=...` | reads that may be a moment old go to a replica (P12) |
| `DEPOSIT_MODE=two-phase` + `PAYMENTS_URL=...` | P12b. Needs a 2nd database (`db/payments.sql`) and `max_prepared_transactions > 0` in `postgresql.conf` (restart PostgreSQL) |
| `DEPOSIT_MODE=saga` + `CARD_URL` + `BROKER_URL` | P12c. Start `node card-company/server.js` and a broker Redis |
| `CRASH_AT=prepare` or `charge` | kills the app on purpose to practise recovery |
