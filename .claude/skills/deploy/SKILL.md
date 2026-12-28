---
name: deploy
description: Deploy or update the application, on an own server with Docker Compose and Caddy or as a single-container image. Use only when the user asks to deploy or publish it.
---

# Deploy

| Route | Use it |
| --- | --- |
| [Own server](#own-server) | a server with Docker and ports 80 and 443 free |
| [Single container](#single-container) | a platform that runs one image per app and provides HTTPS |

Details of the current public instance (address, platform, settings, login file) are not in the
repository. Read `NOTES.local.md` in the repository root if it exists; otherwise ask the user.
Never add those details to a tracked file or a commit message.

## Both routes

- Run the skill `verify-api` first.
- Do not redeploy between a deadline and the publication of grades unless the user asks.
- Never delete the app, the server or a data volume: the data goes with it.
- Do not print passwords in chat or commit them.

## Own server

Docker Compose with Caddy in front ([compose.prod.yaml](../../../compose.prod.yaml),
[deploy/Caddyfile](../../../deploy/Caddyfile)). A new server starts with an empty database.

### Before touching the server

- Confirm with the user which server and host name. Do not deploy without their go-ahead.
- Look first, change nothing: `docker compose version`, `docker ps`, `ss -ltn`. Ports 80 and 443
  must be free. If something else uses them, stop and ask.
- The host name must resolve to the server. Without a domain, `<ip-with-dashes>.sslip.io` works.

### First deployment

The repository may be private: then the server needs access, for example a read-only deploy key
that the user adds.

```bash
git clone <repository> app && cd app
./deploy/init-env.sh
# set DOMAIN in .env
docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
docker compose exec api node generator/seed.ts
```

### Update

```bash
git pull && docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
```

## Single container

The image in [deploy/single-container/](../../../deploy/single-container/) holds TimescaleDB and
the API.

```bash
sh deploy/single-container/pack.sh    # writes upload.zip (ignored by git)
```

- Port `3000`, health check `/api/health`, persistent volume mounted at `/data`.
- The platform must provide HTTPS and must not put its own sign-in in front of the application:
  the lecturer and the course test script reach it directly.
- `ADMIN_PASSWORD` is read only when no account exists.
- Sample data, only for an empty instance: `node --env-file=<that instance's env file>
  generator/seed.ts`. A series with fewer than 48 results gets another 48.

## Check, after either route

- `https://<host>/api/health` returns `{"status":"ok"}` without any sign-in; `http://` redirects
  to `https://`.
- Run the course script against the public address (skill `verify-api`, step 5) with that
  instance's administrator login.
- Tell the user that the address and that login go into the submission form.
