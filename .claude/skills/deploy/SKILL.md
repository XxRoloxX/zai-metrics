---
name: deploy
description: Deploy the application to a public server with HTTPS using Docker Compose and Caddy. Use only when the user asks to deploy or publish it.
---

# Deploy

## Before touching the server

- Confirm with the user which server and host name. Do not deploy without their go-ahead.
- Look first, change nothing: `docker compose version`, `docker ps`, `ss -ltn`. Ports 80 and 443
  must be free. If something else uses them, stop and ask.
- The host name must resolve to the server. Without a domain, `<ip-with-dashes>.sslip.io` works.

## First deployment

The repository is private: the server needs access, for example a read-only deploy key that the
user adds.

```bash
git clone <repository> app && cd app
./deploy/init-env.sh
# set DOMAIN in .env
docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
docker compose exec api node generator/seed.ts
```

## Update

```bash
git pull && docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
```

Do not redeploy between a deadline and the publication of grades unless the user asks.
Never run `docker compose down -v` on the server: it deletes the data.

## Check

- `https://<host>/api/health` returns `{"status":"ok"}`; `http://` redirects to `https://`.
- Run the course script against the public address (skill `verify-api`, step 5) with the server's
  login.
- Tell the user that the address and the login from the server's `.env` go into the form. Do not
  print the password in chat or commit it.
