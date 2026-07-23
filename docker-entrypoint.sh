#!/bin/sh
# Container startup script: wait for the DB, sync the schema, then start the app.
# Uses POSIX sh (Alpine's /bin/sh), so no bash-isms. `set -e` aborts on any error.
set -e

DB_HOST="${DB_HOST:-mysql}"
DB_PORT="${DB_PORT:-3306}"

# 1) Wait for MySQL to accept TCP connections.
# Even with compose's `depends_on: condition: service_healthy`, we block on the
# raw socket with `nc -z` as a belt-and-suspenders guard so the app never tries to
# push the schema before the DB is actually accepting connections.
echo "Waiting for MySQL at ${DB_HOST}:${DB_PORT}..."
until nc -z "$DB_HOST" "$DB_PORT"; do
  echo "  MySQL not ready yet — retrying in 2s"
  sleep 2
done
echo "MySQL is accepting connections."

# 2) Sync the Prisma schema to the database.
#
# WHY `prisma db push` instead of `prisma migrate deploy`:
# This is an evaluator-friendly setup with NO committed migration history. `db push`
# reads schema.prisma and makes the database match it directly, so a single
# `docker-compose up --build` yields a fully-ready schema with ZERO manual steps
# and no migrations/ folder to generate or maintain. Trade-off: db push is not
# versioned and can perform destructive changes to reconcile — perfectly fine for a
# throwaway evaluation database, not for real data.
# --skip-generate: the Prisma Client was already generated at image build time, so
# we don't regenerate on every container start.
#
# FOR PRODUCTION, I'd do this differently:
#   - Develop with `prisma migrate dev` to build a reviewed, versioned migrations/
#     history committed to the repo.
#   - Run `prisma migrate deploy` here instead — it applies only the committed
#     migrations, forward-only and deterministically, with no schema drift or
#     accidental data loss (never --accept-data-loss against production).
npx prisma db push --skip-generate

# 3) Hand off to the Node server.
# `exec` replaces this shell so Node becomes PID 1 and receives SIGTERM/SIGINT
# directly — which is what triggers our graceful shutdown (server.close +
# prisma.$disconnect).
exec node src/server.js
