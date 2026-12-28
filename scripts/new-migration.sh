#!/bin/sh
# scripts/new-migration.sh: writes the next Prisma migration, the SQL that takes a database from the checked-in
# migrations to the current schema. Prisma needs a scratch Postgres to compute it, so this runs in the test stack.
# Usage: scripts/new-migration.sh <snake_case_name> "<what it changes>"   The description becomes the file's header.
set -eu
cd "$(dirname "$0")/.."

name=${1:-}
description=${2:-}
if ! printf '%s' "$name" | grep -Eq '^[a-z0-9_]+$' || [ -z "$description" ]; then
  echo 'Usage: scripts/new-migration.sh <snake_case_name> "<what it changes>"' >&2
  exit 64
fi

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-migration-$$}"

compose() {
  docker compose --file docker-compose.test.yml "$@"
}

cleanup() {
  compose down --volumes --remove-orphans --rmi local >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# The image is built from the working tree, so it sees the edited schema. Only the test image and the database: the
# browsers and the app the test service also depends on aren't needed. Their output goes to stderr, because stdout is
# the SQL.
compose build test >&2
compose up --detach --wait db >&2

# The server's built-in `postgres` database serves as the shadow database, which Prisma wipes: it exists whatever
# POSTGRES_DB the stack sets, and the stack is thrown away afterwards. --exit-code makes Prisma exit 0 when there is
# nothing to migrate and 2 when it wrote SQL.
status=0
sql=$(compose run --rm -T --no-deps --workdir /app/packages/core \
  --env SHADOW_DATABASE_URL=postgresql://app:app@db:5432/postgres test \
  bun run prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema --script --exit-code) ||
  status=$?

case $status in
  2) ;;
  0)
    echo "The schema matches the migrations; there is nothing to migrate." >&2
    exit 1
    ;;
  *) exit "$status" ;;
esac

dir="packages/core/prisma/migrations/$(date -u +%Y%m%d%H%M%S)_$name"
mkdir "$dir"
printf -- '-- Migration: %s\n\n%s\n' "$description" "$sql" >"$dir/migration.sql"
echo "Wrote $dir/migration.sql. Review it, and commit it with the schema change." >&2
