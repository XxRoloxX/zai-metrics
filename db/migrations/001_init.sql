CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE users (
    id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

-- Administrator sessions. Only the SHA-256 of each bearer token is stored.
CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id    integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

CREATE TABLE series (
    id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    min_value  double precision NOT NULL,
    max_value  double precision NOT NULL,
    color      text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    icon       text CHECK (char_length(icon) <= 50),
    unit       text CHECK (char_length(unit) <= 20),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (min_value < max_value)
);

-- A deregistered sensor is kept (revoked_at set) so its results keep their origin.
CREATE TABLE sensors (
    id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    series_id           integer NOT NULL REFERENCES series (id) ON DELETE CASCADE,
    name                text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    key_hash            bytea NOT NULL UNIQUE CHECK (octet_length(key_hash) = 32),
    created_at          timestamptz NOT NULL DEFAULT now(),
    revoked_at          timestamptz,
    last_measurement_at timestamptz,
    UNIQUE (id, series_id)
);
CREATE INDEX sensors_series_idx ON sensors (series_id);

CREATE TABLE measurements (
    id          bigint GENERATED ALWAYS AS IDENTITY,
    series_id   integer NOT NULL REFERENCES series (id) ON DELETE CASCADE,
    sensor_id   integer NOT NULL,
    value       double precision NOT NULL,
    measured_at timestamptz NOT NULL,
    -- TimescaleDB requires the partitioning column in every unique constraint.
    PRIMARY KEY (id, measured_at),
    -- A result can only belong to the series its sensor is assigned to.
    FOREIGN KEY (sensor_id, series_id) REFERENCES sensors (id, series_id) ON DELETE CASCADE
);

SELECT create_hypertable('measurements', by_range('measured_at', INTERVAL '30 days'));

CREATE INDEX measurements_series_time_idx ON measurements (series_id, measured_at);
