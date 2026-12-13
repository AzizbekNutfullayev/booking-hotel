import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "./api/app.js";

import { NoCache, RedisAvailabilityCache } from "./api/cache.js";

import { DepositSaga, HttpCardCompany } from "./coordination/saga.js";

import {
    MemorySpecialRequestRepo,
    PostgresSpecialRequestRepo,
    SpecialRequests
} from "./coordination/specialRequests.js";

import { TwoPhaseDepositFlow } from "./coordination/twoPhase.js";

import {
    EmailNotificationSender,
    QueuedNotificationSender
} from "./notifications/internal.js";

import { EmailService, OutboxRelay } from "./notifications/outbox.js";

import { BookingService, DateRange, Guest } from "./reservations/index.js";

import {
    InMemoryReservationStore,
    PostgresReservationStore
} from "./reservations/internal.js";

import {
    InMemoryUnitOfWork,
    PostgresUnitOfWork
} from "./reservations/unitOfWork.js";

import { Room } from "./rooms/index.js";

import {
    InMemoryRoomCatalog,
    PostgresRoomCatalog
} from "./rooms/internal.js";


// ==================================================
// HELPERS
// ==================================================

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const R7 = new Room("R7", "Standard");
const R8 = new Room("R8", "Deluxe");

const MAYA = new Guest("Maya", "maya@example.com");
const OMAR = new Guest("Omar", "omar@example.com");
const NORA = new Guest("Nora", "nora@example.com");

const nov = (checkIn, checkOut) =>
    new DateRange(
        `2026-11-${String(checkIn).padStart(2, "0")}`,
        `2026-11-${String(checkOut).padStart(2, "0")}`
    );

const names = (rooms) => rooms.map((room) => room.number).join(", ");


// ==================================================
// DEMO
// ==================================================

async function runDemo() {
    const sender = new EmailNotificationSender();

    const service = new BookingService(
        new InMemoryRoomCatalog([R7, R8]),
        new InMemoryReservationStore(),
        sender
    );

    console.log(
        `Free rooms 12-14 Nov: ${names(await service.findFreeRooms(nov(12, 14)))}`
    );

    console.log(
        `Maya books R7 12-14 Nov: ${await service.reserve(MAYA, R7, nov(12, 14))}`
    );

    console.log(
        `Omar books R7 13-15 Nov: ${await service.reserve(OMAR, R7, nov(13, 15))}`
    );

    console.log(
        `Nora books R7 14-16 Nov: ${await service.reserve(NORA, R7, nov(14, 16))}`
    );

    console.log(
        `Omar books R8 15-15 Nov: ${await service.reserve(OMAR, R8, nov(15, 15))}`
    );

    console.log(
        `Free rooms 12-14 Nov: ${names(await service.findFreeRooms(nov(12, 14)))}`
    );

    console.log(`Maya cancels R101: ${await service.cancel("R101")}`);

    console.log(
        `Free rooms 12-14 Nov: ${names(await service.findFreeRooms(nov(12, 14)))}`
    );

    console.log(`Confirmation emails sent: ${sender.sent}`);
}


// ==================================================
// RACE TEST
// ==================================================

async function runRace() {
    const store = new InMemoryReservationStore();

    const service = new BookingService(
        new InMemoryRoomCatalog([R7, R8]),
        store,
        new EmailNotificationSender(),
        { slowStepMs: 500 }
    );

    const stay = nov(12, 14);

    console.log(
        "Maya and Omar both book R7 for 12-14 Nov at the same moment..."
    );

    const mayaRequest = service.reserve(MAYA, R7, stay);

    await sleep(100);

    const omarRequest = service.reserve(OMAR, R7, stay);

    const [maya, omar] = await Promise.all([mayaRequest, omarRequest]);

    console.log(`Maya: ${maya}`);
    console.log(`Omar: ${omar}`);

    const confirmed = store.countConfirmed(R7, stay);

    console.log(`Confirmed reservations for R7 on 12-14 Nov: ${confirmed}`);

    console.log(
        confirmed > 1
            ? "Double booking! Both requests checked before either one saved."
            : "Only one guest has R7."
    );
}


// ==================================================
// COUNTING STORE
// ==================================================

class CountingStore {
    searchQueries = 0;
    #inner;

    constructor(inner) {
        this.#inner = inner;

        return new Proxy(this, {
            get(target, prop) {
                if (prop in target) {
                    return Reflect.get(target, prop, target);
                }

                const value = target.#inner[prop];

                if (typeof value !== "function") {
                    return value;
                }

                if (prop === "hasOverlap") {
                    return (...args) => {
                        target.searchQueries += 1;
                        return value.apply(target.#inner, args);
                    };
                }

                return value.bind(target.#inner);
            }
        });
    }
}


// ==================================================
// BUILD PARTS
// ==================================================

async function buildParts() {
    const parts = {
        cleanup: []
    };


    // DATABASE

    if (!process.env.DATABASE_URL) {
        console.log(
            "DATABASE_URL is not set: using in-memory stores (bookings are lost on restart)."
        );

        const store = new InMemoryReservationStore();

        parts.catalog = new InMemoryRoomCatalog([R7, R8]);
        parts.store = store;
        parts.unitOfWork = new InMemoryUnitOfWork(store);
    } else {
        const { default: pg } = await import("pg");

        pg.types.setTypeParser(1082, (value) => value);

        const quiet = (pool, name) => {
            pool.on("error", (error) => {
                console.log(`${name} connection lost: ${error.message}`);
            });
        };

        const pool = new pg.Pool({
            connectionString: process.env.DATABASE_URL
        });

        quiet(pool, "database");

        await pool.query("SELECT 1");

        const replica = process.env.REPLICA_URL
            ? new pg.Pool({
                  connectionString: process.env.REPLICA_URL,
                  max: 5
              })
            : null;

        if (replica) {
            quiet(replica, "replica");
        }

        parts.replicaFallbacks = 0;

        parts.catalog = new PostgresRoomCatalog(pool);

        parts.store = new PostgresReservationStore(pool, {
            replica,
            onReplicaFallback: () => {
                parts.replicaFallbacks += 1;
            }
        });

        parts.unitOfWork = new PostgresUnitOfWork(pool);

        parts.pool = pool;

        parts.cleanup.push(
            () => pool.end(),
            () => (replica ? replica.end() : Promise.resolve())
        );

        console.log("Using PostgreSQL.");
    }


    // REDIS CACHE

    if (process.env.REDIS_URL) {
        const { createClient } = await import("redis");

        const client = createClient({
            url: process.env.REDIS_URL
        });

        client.on("error", (error) => {
            console.log(`Redis error: ${error.message}`);
        });

        await client.connect();

        parts.cache = new RedisAvailabilityCache(client);

        parts.cleanup.push(() => client.quit().catch(() => {}));

        console.log("Search cache: Redis (TTL 30 s).");
    } else {
        parts.cache = new NoCache();

        console.log("Search cache: off (set REDIS_URL to turn it on).");
    }

    return parts;
}


// ==================================================
// MAIN SERVER
// ==================================================

async function runServer() {
    const parts = await buildParts();

    const email = new EmailNotificationSender({
        delayMs: Number(process.env.EMAIL_DELAY_MS ?? 0)
    });

    const mode = process.env.DEPOSIT_MODE ?? "off";

    const makeStore = (db) => new PostgresReservationStore(db);

    const background = [];

    let depositFlow = null;

    let sagaStats = () => ({});


    // DEPOSIT REQUIREMENT

    if (mode !== "off" && !parts.pool) {
        throw new Error(
            "DEPOSIT_MODE needs DATABASE_URL (a deposit needs PostgreSQL)."
        );
    }


    if (mode === "two-phase") {

        // ==================================================
        // TWO PHASE COMMIT
        // ==================================================

        if (!process.env.PAYMENTS_URL) {
            throw new Error("PAYMENTS_URL is required for two-phase commit.");
        }

        const { default: pg } = await import("pg");

        const paymentsPool = new pg.Pool({
            connectionString: process.env.PAYMENTS_URL
        });

        paymentsPool.on("error", (error) => {
            console.log(`payments connection lost: ${error.message}`);
        });

        parts.cleanup.push(() => paymentsPool.end());

        const flow = new TwoPhaseDepositFlow({
            hotelPool: parts.pool,
            paymentsPool,
            makeStore,
            crashAfterPrepare: process.env.CRASH_AT === "prepare"
        });

        const finished = await flow.recover();

        console.log(
            `Two-phase commit on. Recovered at start: ${JSON.stringify(finished)}`
        );

        depositFlow = flow;

    } else if (mode === "saga") {

        // ==================================================
        // SAGA
        // ==================================================

        const cardUrl = process.env.CARD_URL ?? "http://localhost:5090";

        const flow = new DepositSaga({
            pool: parts.pool,
            makeStore,
            card: new HttpCardCompany(cardUrl),
            crashAfterCharge: process.env.CRASH_AT === "charge"
        });

        try {
            const recovered = await flow.recover();

            console.log(
                `Saga on. Recovered at start: ${JSON.stringify(recovered)}`
            );
        } catch (error) {
            console.log(
                `Saga recovery could not finish (is the card company up?): ${error.message}`
            );
        }

        depositFlow = flow;


        // OUTBOX AND EMAIL SERVICE

        if (process.env.BROKER_URL) {
            const { createClient } = await import("redis");

            const broker = createClient({
                url: process.env.BROKER_URL
            });

            const reader = broker.duplicate();

            broker.on("error", () => {});
            reader.on("error", () => {});

            await broker.connect();
            await reader.connect();

            const relay = new OutboxRelay({
                pool: parts.pool,
                broker
            });

            const emailService = new EmailService({
                pool: parts.pool,
                brokerReader: reader
            });

            relay.start();

            await emailService.start();

            background.push(
                () => relay.stop(),
                () => emailService.stop()
            );

            parts.cleanup.push(
                () => broker.quit().catch(() => {}),
                () => reader.quit().catch(() => {})
            );

            sagaStats = () => ({
                outbox: {
                    published: relay.published
                },
                emailService: {
                    sent: emailService.sent,
                    skipped: emailService.skipped
                }
            });

            console.log(
                "Outbox relay and email service started (broker: Redis stream 'notes')."
            );
        } else {
            console.log(
                "BROKER_URL is not set: confirmations stay in the outbox and are not delivered."
            );
        }
    }


    // ==================================================
    // BOOKING SERVICE
    // ==================================================

    const queued =
        process.env.QUEUE === "off" || mode === "saga"
            ? null
            : new QueuedNotificationSender(email, {
                  maxWaiting: Number(process.env.QUEUE_MAX ?? 10)
              });

    const store = new CountingStore(parts.store);

    const service = new BookingService(
        parts.catalog,
        store,
        queued ?? email,
        {
            slowStepMs: Number(process.env.HOTEL_SLOW_STEP ?? 0),
            unitOfWork: parts.unitOfWork,
            depositFlow
        }
    );


    // ==================================================
    // SPECIAL REQUESTS
    // ==================================================

    const specialRequests = new SpecialRequests(
        parts.pool
            ? new PostgresSpecialRequestRepo(parts.pool)
            : new MemorySpecialRequestRepo(),

        async (id) => (await service.view(id, { fresh: true })) !== null
    );


    // ==================================================
    // STATISTICS
    // ==================================================

    const statsProvider = async () => ({
        searchDbQueries: store.searchQueries,

        cache: {
            hits: parts.cache.hits,
            misses: parts.cache.misses
        },

        queue: queued ? queued.counts() : { mode: "off" },

        replicaFallbacks: parts.replicaFallbacks ?? 0,

        depositMode: mode,

        ...sagaStats()
    });


    // ==================================================
    // API
    // ==================================================

    const openApiPath = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "docs",
        "openapi.yaml"
    );

    const port = Number(process.env.HOTEL_PORT ?? 5080);

    const app = createApp({
        service,
        catalog: parts.catalog,
        openApiPath,
        cache: parts.cache,
        statsProvider,
        specialRequests,
        listRefundTasks: async () => parts.store.listRefundTasks()
    });


    // ==================================================
    // START SERVER
    // ==================================================

    const server = app.listen(port, () => {
        console.log(`Hotel app listening on http://localhost:${port}`);

        if (mode === "saga") {
            console.log(
                `Card company URL: ${process.env.CARD_URL ?? "http://localhost:5090"}`
            );
        }
    });


    // ==================================================
    // SHUTDOWN
    // ==================================================

    let stopping = false;

    const stop = async () => {
        if (stopping) {
            return;
        }

        stopping = true;

        console.log("Stopping: draining the email queue...");

        await new Promise((resolve) => {
            server.close(resolve);
        });

        if (queued) {
            await queued.drain();
        }

        for (const stopIt of background) {
            await stopIt();
        }

        for (const close of parts.cleanup) {
            await close();
        }

        process.exit(0);
    };

    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
}


// ==================================================
// START APPLICATION
// ==================================================

if (process.argv.includes("--race")) {
    await runRace();
} else if (process.argv.includes("--demo")) {
    await runDemo();
} else {
    await runServer();
}
