#!/bin/sh
# Writes .env with random passwords. Never overwrites an existing file.
set -eu
cd "$(dirname "$0")/.."
if [ -e .env ]; then
  echo ".env already exists, leaving it unchanged"
  exit 0
fi
random() { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24; }
umask 077
cat > .env <<END
DB_PASSWORD=$(random)
ADMIN_USERNAME=admin
ADMIN_PASSWORD=$(random)
API_PORT=3000
API_URL=http://localhost:3000
# Public host name, needed only with compose.prod.yaml
DOMAIN=
END
echo "Wrote .env (admin login is in ADMIN_USERNAME / ADMIN_PASSWORD)"
