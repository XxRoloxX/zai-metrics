#!/bin/bash
# Runs PostgreSQL and the API in one container and stops both when either one exits.
set -eu

# Only one container may use the data directory. During a redeploy the new one waits here until
# the old one has stopped; two PostgreSQL servers on the same files would corrupt them.
mkdir -p "$(dirname "$PGDATA")"
exec 9>"$(dirname "$PGDATA")/database.lock"
flock 9

# The database listens on the loopback interface only, so nothing outside the container can
# reach it. Loopback connections are trusted; the random password is never needed again.
export POSTGRES_USER=zai POSTGRES_DB=zai
export POSTGRES_PASSWORD="$(head -c 24 /dev/urandom | base64)"
docker-entrypoint.sh postgres -c listen_addresses=127.0.0.1 &
database=$!
api=

stop() {
  trap - INT TERM
  if [ -n "$api" ]; then
    kill -TERM "$api" 2>/dev/null || true
    wait "$api" || true
  fi
  # SIGINT is PostgreSQL's fast shutdown.
  kill -INT "$database" 2>/dev/null || true
  wait "$database" || true
}
trap 'stop; exit 0' INT TERM

# TCP on purpose: the temporary server used during first start has no TCP listener.
until pg_isready -q -h 127.0.0.1 -U zai -d zai; do
  kill -0 "$database" 2>/dev/null || exit 1
  sleep 1
done

PGHOST=127.0.0.1 PGUSER=zai PGDATABASE=zai gosu nobody node src/server.ts &
api=$!

status=0
wait -n || status=$?
stop
exit "$status"
