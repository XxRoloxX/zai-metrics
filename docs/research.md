# Research and decisions

As of 27 Dec 2026. "Verified" means run or read from the source at that time.

## Decisions by the user

| Topic | Decision |
| --- | --- |
| Language | TypeScript on Node.js, as few dependencies as possible |
| HTTP framework | Express 5 since 28 Dec 2026 (before that, a small router on `node:http`) |
| Database | TimescaleDB |
| Domain | general metrics (air quality until 28 Dec 2026); Prometheus is only the model for the topic, the course contract stays |
| Repository | private GitHub repository |
| Deployment | Docker Compose with Caddy on an own server; a single-container build for platforms that run one image per app |

## Language

Go was asked about first. It is not on the T1 list, so it was dropped, although the black-box
tests would not notice.

Node.js covers much of what the API needs without packages (verified on Node 26):

- `node:http` for the server (Express runs on it);
- `crypto.argon2` for Argon2id (Node 24.7+);
- type stripping, so `.ts` files run without a build step (`erasableSyntaxOnly` is on:
  no enums, namespaces or parameter properties, and imports end in `.ts`).

There is no built-in PostgreSQL client, hence `pg`.

## Database options

| Option | Bonus | Foreign keys to results | Note |
| --- | --- | --- | --- |
| SQLite (`node:sqlite`) | no | yes | zero dependencies |
| PostgreSQL, MariaDB | no | yes | driver needed |
| **TimescaleDB** | yes, named in the PDF | yes | chosen |
| InfluxDB + SQLite | yes, named | no | HTTP API; v2 can delete by time and tag; v3 Core delete not confirmed |
| MongoDB | yes, named | no | driver needed |
| QuestDB, ClickHouse | unclear ("etc.") | no | not investigated in depth |
| The user's own database + SQLite | uncertain | no | needs C++ work, see below |

TimescaleDB facts that shaped the schema:

- a hypertable may reference ordinary tables, but every unique constraint, including the
  primary key, must contain the partitioning column
  ([constraints](https://www.tigerdata.com/docs/use-timescale/latest/schema-management/about-constraints),
  [primary keys](https://www.tigerdata.com/docs/learn/data-model/primary-keys-time-and-uniqueness));
- the image is `timescale/timescaledb:<version>-pg18`; `PGDATA` is set explicitly so the volume
  path does not depend on the image default
  ([upgrade guide](https://www.tigerdata.com/docs/deploy/self-hosted/upgrades/upgrade-docker)).

The bonus is judged at E2 from the recording and code.

### The user's own database

[XxRoloxX/timeseries-database](https://github.com/XxRoloxX/timeseries-database) (public, C++,
LSM tree with a TCP text protocol). Not used. Verified by building and running it:

- data still in the memtable (under 150 points per series) is lost on `SIGTERM`;
- only one client is served at a time;
- 400 written points were all read back, so flushing worked.

From reading the code: no delete; 32-bit integer timestamps (same-second Unix times would
overwrite each other); values are 4-byte floats; inserts get no reply and read replies have no
end marker; no commit log.

## Design choices in the code

| Choice | Reason |
| --- | --- |
| Opaque bearer token, SHA-256 stored in `sessions` | contract allows it; logout revokes at once |
| Deregistering sets `sensors.revoked_at` | results must stay and keep their sensor |
| Composite FK `(sensor_id, series_id)` | a result cannot land in another series |
| Insert locks the series `FOR SHARE`, range change locks it `FOR UPDATE` | no out-of-range result slips in during a change |
| Lock order series, then sensor | matches the cascade when a series is deleted |
| Syntax errors 400, rule violations 422 | contract's general rules |
| `dummyHash` on unknown username | equal login timing |

Not done: rate limiting of logins, refresh tokens, CORS headers (the UI is meant to be same-origin).

## Gotchas

- The API sends `Content-Security-Policy: default-src 'none'` on every response
  (`src/middleware/headers.ts`). Serving the E2 front end from this process needs a different policy for
  static files, or the page will load nothing.
- Unknown paths return a 404 problem document, so static file serving must be added.
- `ADMIN_PASSWORD` and `DB_PASSWORD` in `.env` only apply when the database is first created.
- `parseArgs` rejects `--min -5`; `generator/generate.ts` rewrites it to `--min=-5`.
- The compose `db` health check uses TCP so it ignores the temporary server of the first start.
- If a public image pull fails with `unauthorized`, a stale Docker Hub login is the likely cause
  (`docker logout`).
- Port 80 may be taken on a development machine; `compose.prod.yaml` needs 80 and 443.
