# Guide for coding agents

University project "Zaawansowane Aplikacje Internetowe 26Z": an application that collects IoT
measurements. This repository holds the E1 stage (API, database, generator) in TypeScript on
TimescaleDB.

## Read first

| File | Content |
| --- | --- |
| [docs/research.md](docs/research.md) | decisions, why, and known pitfalls |
| [README.md](README.md) | setup, generator options, schema diagram, deployment |

Skills: [verify-api](.claude/skills/verify-api/SKILL.md) after changing code,
[deploy](.claude/skills/deploy/SKILL.md) to publish.

## Layout

| Path | Content |
| --- | --- |
| `src/app.ts` | the Express app: which router is mounted where |
| `src/middleware/` | auth, body parsing, method and `Accept` checks, errors, headers |
| `src/server.ts` | creates the repositories, wires them into the routes, migrates and listens |
| `src/domain.ts` | the types the application works with and the range rule |
| `src/repositories/` | storage interfaces in `types.ts`, PostgreSQL adapters in `postgres/` |
| `src/db.ts` | connection pool, transactions and migrations |
| `src/http/` | Problem Details, validation, router factory |
| `src/routes/` | one file per resource; HTTP only, no SQL |
| `db/migrations/` | SQL applied on start, in name order |
| `generator/` | sensor emulator (`generate.ts`) and sample data (`seed.ts`) |
| `test/` | tests of what the course script does not cover |

## Rules

- Do not change the paths, fields or status codes of the contract. Additions are allowed; record
  them in the README.
- Ask before adding a dependency. The user wants as few as possible.
- Never edit an applied migration; add a new numbered file.
- SQL always uses parameters. Do not commit `.env`, passwords or sensor keys.
- Results have no update or delete operation; they disappear only with their series.
- Keep commits small and descriptive: the history is graded (T9). Do not rewrite or backdate it.
- The author must be able to explain the code and must declare AI use, so prefer plain code and
  keep the README's "AI tools" section accurate.
- Do not deploy, make the repository public or submit anything without the user's go-ahead.

## Commands

```bash
./deploy/init-env.sh                                  # once, creates .env
docker compose up -d --build --wait                   # API on http://localhost:3000
docker compose exec api node generator/seed.ts        # sample data
npm ci && npm run typecheck && npm test               # needs Node 24.7+ and the running stack
```
