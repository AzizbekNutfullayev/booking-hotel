-- The PAYMENTS database (only needed for P12b, DEPOSIT_MODE=two-phase). A second, separate database.
-- Create an empty database called "payments", then run this file in it.

CREATE TABLE deposits (
    reservation_id text PRIMARY KEY,
    amount_eur     integer NOT NULL CHECK (amount_eur > 0),
    guest_email    text NOT NULL
);
