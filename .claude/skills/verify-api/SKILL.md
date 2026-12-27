---
name: verify-api
description: Build the stack and check it with the type checker, the project tests and the course's test script. Use after changing code, the schema or the Compose files, and before a deployment or submission.
---

# Verify the API

Run from the repository root. Needs Docker with Compose and Node.js 24.7+.

1. Create `.env` if it is missing: `./deploy/init-env.sh`
2. Rebuild and start: `docker compose up -d --build --wait`
3. Sample data (skips series that already have it): `docker compose exec api node generator/seed.ts`
4. Project checks: `npm ci && npm run typecheck && npm test`
5. Course script, for both stages:

```bash
set -a; . ./.env; set +a
for stage in E1 E2; do
  node zai-tests.mjs --app "$API_URL" --user "$ADMIN_USERNAME" --pass "$ADMIN_PASSWORD" --stage $stage
done
```

## Reading the results

- E1 must pass completely.
- In E2, A3 must pass completely. Locally, A4 fails three checks until there is HTTPS and a front
  page. Add `--lighthouse` once there is a UI (needs Chrome or Chromium).
- A failure mentioning login usually means `.env` changed after the database was created.
- Server errors are in `docker compose logs api` with `"level":"error"`.

The tests create and delete `ZAI-TEST-*` series and, in `npm test`, change the admin password and
change it back. Ask before running them against a deployment that is waiting to be graded.

Report the actual counts.
