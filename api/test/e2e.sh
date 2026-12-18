#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
image=$(docker build -q ../bdd)
unset DATABASE_URL PGSSLMODE PGSERVICE
export PGHOST=127.0.0.1 PGUSER=postgres PGDATABASE=biblio_e2e
export PGPASSWORD=$(openssl rand -hex 24)
export JWT_SECRET=$(openssl rand -hex 48)
export BIBLIO_TEST_DB=1 NODE_ENV=test
db=$(docker run -d --rm -p 127.0.0.1::5432 -e POSTGRES_DB="$PGDATABASE" \
  -e POSTGRES_PASSWORD="$PGPASSWORD" "$image")
trap 'docker rm -f "$db" >/dev/null || true' EXIT
PGPORT=$(docker port "$db" 5432/tcp | cut -d: -f2)
export PGPORT
for i in {1..60}; do
  if docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres -d "$PGDATABASE"; then
    node --test --test-concurrency=1 test/routes.mjs test/integration.mjs test/prisma.mjs
    exit 0
  fi
  sleep 1
done
docker logs "$db"
exit 1
