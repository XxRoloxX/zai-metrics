# One container with TimescaleDB and the API, for platforms that run a single image per app.
# Build from the repository root: docker build -f deploy/single-container/Dockerfile .
# Locally and on an own server use compose.yaml instead.
FROM node:26-alpine AS node
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM timescale/timescaledb:2.32.3-pg18
RUN apk add --no-cache libstdc++ libatomic
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=node /app/node_modules ./node_modules
COPY package.json ./
COPY db ./db
COPY src ./src
COPY generator ./generator
COPY deploy/single-container/start.sh /usr/local/bin/start.sh
# The data directory is on the platform's persistent volume.
ENV NODE_ENV=production PGDATA=/data/pgdata TIMESCALEDB_TELEMETRY=off
EXPOSE 3000
HEALTHCHECK --interval=10s --start-period=60s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
ENTRYPOINT []
CMD ["bash", "/usr/local/bin/start.sh"]
