# Metrics collector (ZAI 26Z)

REST API for collecting and presenting metrics such as CPU load or request latency. Agents
act as the course's sensors and push results with their own API keys; a sensor emulator
generates the values. It implements the course contract `zai-api-26z.yaml`. This is stage E1;
the user interface comes in E2.

## Technology

| Part | Choice | Why |
| --- | --- | --- |
| Backend | TypeScript on Node.js with Express 5 | Routing and middleware for auth, body parsing and errors; Node runs `.ts` files directly and has Argon2id built in. |
| Database | TimescaleDB (PostgreSQL 18) | Relational, with foreign keys and constraints, and partitions results by time. |
| Dependencies | `express` and `pg` at run time; `typescript` and type packages for checking | |
| Deployment | Docker Compose with Caddy for HTTPS; optional single-container image | Compose runs locally and on a server; the single image is for platforms that run one image per app. |

## Run locally

Needs Docker with Compose. The generator and tests also need Node.js 24.7 or newer.

```bash
./deploy/init-env.sh              # writes .env with random passwords
docker compose up -d --build --wait
```

The API is at <http://localhost:3000>. The administrator login is `ADMIN_USERNAME` /
`ADMIN_PASSWORD` from `.env`. The account is created on the first start; changing `.env`
later does not change it (use `PUT /api/auth/password`).

Load the sample data (5 series, 48 hourly results each, sent through the API):

```bash
docker compose exec api node generator/seed.ts
```

Checks:

```bash
npm ci
npm run typecheck
npm test
```

The course's test script runs with
`node zai-tests.mjs --app http://localhost:3000 --user admin --pass '<password>' --stage E1`.

`docker compose down` stops the application and keeps the data. `docker compose down -v`
deletes the data.

## Sensor emulator

Register a sensor to get its API key. The key is shown only once.

```bash
set -a; . ./.env; set +a
TOKEN=$(curl -s http://localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
curl -s http://localhost:3000/api/sensors -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"name":"Laptop","seriesId":1}'
```

Then send results:

```bash
export SENSOR_API_KEY=...   # apiKey from the answer above

# 48 past results, one per hour, ending now
node generator/generate.ts --history --count 48 --interval 3600 --mode sine --min 20 --max 60

# live results every 10 seconds until Ctrl+C
node generator/generate.ts --count 0 --interval 10 --mode walk --min 5 --max 80
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--url` | API address (or `API_URL`) | `http://localhost:3000` |
| `--key` | sensor API key (or `SENSOR_API_KEY`) | required |
| `--count` | number of results, `0` = until Ctrl+C | 10 |
| `--interval` | seconds between results | 5 |
| `--mode` | `random`, `sine` or `walk` | `random` |
| `--min`, `--max` | range of generated values | 0, 100 |
| `--period` | length of one sine cycle in seconds | 86400 |
| `--noise` | disturbance of the sine wave, 0 to 1 | 0.1 |
| `--history` | send past results without waiting | off |
| `--end` | time of the last historical result | now |

A value outside the series range is reported as `REJECTED` with the reason, and also appears
in the server's error log (`docker compose logs api`).

## Database

The schema is in [db/migrations/001_init.sql](db/migrations/001_init.sql) and is applied
on start.

```mermaid
erDiagram
    users ||--o{ sessions : has
    series ||--o{ sensors : "is fed by"
    series ||--o{ measurements : groups
    sensors ||--o{ measurements : sends
    users { int id PK
            text username UK
            text password_hash }
    sessions { bytea token_hash PK
               int user_id FK
               timestamptz expires_at }
    series { int id PK
             text name
             float8 min_value
             float8 max_value
             text color
             text icon
             text unit }
    sensors { int id PK
              int series_id FK
              text name
              bytea key_hash UK
              timestamptz revoked_at
              timestamptz last_measurement_at }
    measurements { bigint id PK
                   timestamptz measured_at PK
                   int series_id FK
                   int sensor_id FK
                   float8 value }
```

- `measurements` is a hypertable split into 30-day chunks, indexed by `(series_id, measured_at)`.
- A composite foreign key `(sensor_id, series_id)` stops a result from landing in a series
  other than its sensor's.
- Deleting a series cascades to its sensors and results.
- Deregistering a sensor sets `revoked_at`: the key stops working, the results stay.

## Security

- Passwords are hashed with Argon2id ([src/crypto.ts](src/crypto.ts)).
- All SQL uses parameters.
- Login returns a random bearer token valid for one hour; only its SHA-256 is stored, and
  logout deletes it.
- Every administrator operation checks the token on the server ([src/middleware/auth.ts](src/middleware/auth.ts)).
- Sensor keys are 256 random bits, stored only as SHA-256.
- Errors are RFC 9457 Problem Details without stack traces; request bodies are limited to 16 KiB.

## Additions to the API contract

The contract's paths, fields and status codes are unchanged. In addition:

- results include `sensorId`;
- validation errors list the affected fields in `errors`;
- `405` (with `Allow`) for unsupported methods and `413` for bodies over 16 KiB;
- `GET /api/health` returns `503` when the database is unreachable.

## Deploy on a server

The server needs Docker with Compose, ports 80 and 443 free, and a host name pointing to
it. Without a domain, a name such as `203-0-113-5.sslip.io` (your IP address with dashes)
resolves to the server.

```bash
git clone <repository> app && cd app
./deploy/init-env.sh
# edit .env: set DOMAIN=your.host.name
docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
docker compose exec api node generator/seed.ts
```

Caddy obtains the certificate and redirects HTTP to HTTPS. Then run the course tests against
`https://your.host.name` with the login from the server's `.env`.

## Single-container build

For platforms that run one image per app and have no managed TimescaleDB,
[deploy/single-container/Dockerfile](deploy/single-container/Dockerfile) puts the database and the API into one container:

- the database listens only inside the container; its files are on a persistent volume at `/data`;
- [deploy/single-container/start.sh](deploy/single-container/start.sh) locks the data directory, so two
  containers never use it at once during a redeploy;
- the container serves plain HTTP on port 3000 (health check `/api/health`), so the platform
  has to provide HTTPS.

`sh deploy/single-container/pack.sh` writes `upload.zip` with that Dockerfile at its root.

## E1 submission

1. API address: `https://your.host.name`
2. Test administrator login: from the server's `.env`. Keep it working until grading.
3. Repository link, shared with the lecturer if private.

## AI tools

Claude Code (Anthropic) was used to write the code and this document.
