-- Hotel database: ALL tables from P07 to P12c in one file.
-- Run it once, in an empty database (pgAdmin: Query Tool -> paste -> F5).

-- Lets the database compare "room = same" together with "dates overlap" in ONE rule (P09).
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------- Rooms
CREATE TABLE rooms (
    number text PRIMARY KEY,           -- 'R7', 'R8'
    type   text NOT NULL               -- 'Standard', 'Deluxe'
);

INSERT INTO rooms (number, type) VALUES
    ('R7', 'Standard'),
    ('R8', 'Deluxe');

-- ---------------------------------------------------------------- Reservations
-- Reservation ids: R101, R102 ... come from this sequence (P09: two requests can never get the same id).
CREATE SEQUENCE reservation_id_seq START 101;

CREATE TABLE reservations (
    id           text PRIMARY KEY,
    guest_name   text NOT NULL,
    guest_email  text NOT NULL,
    room_number  text NOT NULL REFERENCES rooms (number),
    check_in     date NOT NULL,
    check_out    date NOT NULL,
    status       text NOT NULL CHECK (status IN ('Pending', 'Confirmed', 'Cancelled')),
    CHECK (check_out > check_in),
    -- THE booking rule, kept by the database itself (P09): one room, one night, at most one live reservation.
    -- daterange(check_in, check_out) is half-open: the check-out day is NOT part of the stay.
    -- Cancelled reservations do not count.
    CONSTRAINT no_double_booking
        EXCLUDE USING gist (room_number WITH =, daterange(check_in, check_out) WITH &&)
        WHERE (status IN ('Pending', 'Confirmed'))
);

-- ---------------------------------------------------------------- P11: Idempotency-Key
CREATE TABLE idempotency_keys (
    key            text PRIMARY KEY,     -- the key is the primary key: a second request with it collides
    request_hash   text NOT NULL,        -- which booking this key was first used for
    reservation_id text                  -- the answer, remembered next to the key
);

-- ---------------------------------------------------------------- P12c: front-desk in-tray for refused refunds
CREATE TABLE refund_tasks (
    reservation_id text PRIMARY KEY,
    reason         text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- P12b: two-phase commit decisions
CREATE TABLE two_phase_decisions (
    gid        text PRIMARY KEY,
    decision   text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- P12c: saga, outbox, emails
CREATE TABLE saga_runs (
    reservation_id text PRIMARY KEY,
    state          text NOT NULL,        -- Held, Confirmed, Declined, Released, Refunded
    amount_eur     integer NOT NULL
);

CREATE TABLE outbox (                    -- notes written in the booking's own transaction
    id           bigserial PRIMARY KEY,
    topic        text NOT NULL,
    payload      jsonb NOT NULL,
    published_at timestamptz             -- NULL = not published yet
);

CREATE TABLE emails (                    -- one row per note handled: the primary key skips duplicates
    note_id bigint PRIMARY KEY,
    payload jsonb NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- P12c step 5: special requests and clashes
CREATE TABLE special_requests (
    reservation_id text PRIMARY KEY,
    text           text NOT NULL,
    vector         jsonb NOT NULL        -- {"web": 1, "tablet": 0}
);

CREATE TABLE clashes (
    id              bigserial PRIMARY KEY,
    reservation_id  text NOT NULL,
    current_text    text,
    current_vector  jsonb,
    incoming_text   text,
    incoming_vector jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);
