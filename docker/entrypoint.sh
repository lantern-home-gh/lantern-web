#!/bin/sh
# docker/entrypoint.sh: starts one role of the Lantern image: `web` (the Next.js server), `worker` (background jobs),
# or `migrate` (back up, apply pending migrations, and exit, or with --stay-up stay healthy). Others run as given.
set -eu

data_dir="${APP_DATA_DIR:-/data}"

# The image runs as `bun`, but a bind-mounted data directory (./data in docker-compose.yml) is created by Docker and
# owned by root, so `bun` can't write to it. Started as root, which docker-compose.yml does for migrate only, the
# entrypoint hands the directory to `bun` and then runs everything else as `bun`. The recursive chown runs only while
# the owner is wrong, so a large photo library isn't walked on every start.
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$data_dir"
  if [ "$(stat -c %U "$data_dir")" != bun ]; then
    echo "entrypoint: giving $data_dir to the bun user"
    chown -R bun:bun "$data_dir"
  fi
  exec setpriv --reuid=bun --regid=bun --init-groups --no-new-privs -- "$0" "$@"
fi

# Exports DATABASE_URL's parts as libpq's environment variables (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, and
# PGSSLMODE), which psql and pg_dump read when given no --dbname. A URL on their command line would show its password
# to every user of the host in `ps`, for as long as they run; the worker's backups connect the same way.
# docker/libpq-env.mjs, beside this script, prints the variables quoted for eval.
use_libpq_environment() {
  # Assigned on its own line so a URL the helper can't read stops the script (set -e).
  libpq_env="$(bun "$(dirname "$0")/libpq-env.mjs")"
  eval "$libpq_env"
}

# Prints whether the database holds any table outside the system schemas. A new installation has none, so there is
# nothing to back up. Connects through libpq's environment (use_libpq_environment).
database_has_tables() {
  psql --no-psqlrc --quiet --tuples-only --no-align --command="
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p') AND n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\_%'
    )"
}

# The migrate role (OPS-5). Compose starts web and worker only if this succeeds, so a failed backup or migration keeps
# the old schema and stops the new version from starting. A failed backup also stops the migration: a migration
# without a dump to roll back to is the one thing worse than not starting. With MIGRATE_SKIP_BACKUP=yes (only the
# --stay-up mode's restart of a container that already backed up and migrated sets it) the dump is left out.
migrate() {
  : "${DATABASE_URL:?DATABASE_URL is not set; see .env.example}"
  backups="$data_dir/backups"
  mkdir -p "$backups"
  # A dump cut off by a container that was stopped or killed leaves its partial file, as large as the database, and
  # nothing else removes it: pruning reads only complete .dump files. Only this role writes these names.
  rm -f "$backups"/pre-migrate-*.dump.partial
  use_libpq_environment

  # Assigned on its own line so a failed query stops the script (set -e), rather than reading as an empty database
  # and skipping the backup.
  has_tables="$(database_has_tables)"
  if [ "${MIGRATE_SKIP_BACKUP:-no}" = yes ]; then
    echo "migrate: this container backed up and migrated before; skipping the backup"
  elif [ "$has_tables" = t ]; then
    dump="$backups/pre-migrate-$(date -u +%Y%m%dT%H%M%SZ).dump"
    echo "migrate: backing up the database to $dump"
    # Custom format: compressed, and pg_restore can restore all of it or chosen tables. Written under a temporary name
    # and renamed when complete, so an interrupted dump never looks like a usable backup. Readable by the bun user
    # only, since it holds everything in the database. A failed dump's partial file goes at once, since each attempt
    # writes under a new name.
    if ! (umask 077 && pg_dump --format=custom --file="$dump.partial"); then
      rm -f "$dump.partial"
      echo "migrate: the backup failed, so no migration ran" >&2
      exit 1
    fi
    mv "$dump.partial" "$dump"
  else
    echo "migrate: the database is empty; skipping the backup"
  fi

  echo "migrate: applying pending migrations"
  # Core's folder, where the Prisma config is; its node_modules links into /app/migrate/node_modules (docker/Dockerfile).
  # MIGRATE_CORE_DIR is for scripts/entrypoint.test.ts alone, which has no /app.
  cd "${MIGRATE_CORE_DIR:-/app/migrate/packages/core}"
  exec bun node_modules/.bin/prisma migrate deploy
}

# Where --stay-up keeps its state: in the container's own writable layer, which a restart of the container keeps and a
# new container (a new image, a changed setting, or --force-recreate) starts without. `ready` is what the compose
# healthcheck tests; `last` is how this container's last attempt ended. MIGRATE_STATE_DIR is for the tests alone.
state_dir="${MIGRATE_STATE_DIR:-/tmp/lantern-migrate}"

# Idles as one sleeping process until stopped. A TERM or INT ends it at once, the sleep with it, so `docker stop`
# doesn't wait out its grace period.
idle() {
  trap 'kill "$sleeper" 2>/dev/null; exit 0' TERM INT
  while :; do
    sleep 3600 &
    sleeper=$!
    wait "$sleeper"
  done
}

# The migrate role with --stay-up (#1916; docs/decisions/1916-migrate-stays-up.md). Arcane counts a project as running
# only while every container runs, so a migrate that exits 0 showed every project as partially running. This one stays
# up once it succeeds, healthy, and web and worker wait for it to be healthy rather than to have exited.
#
# Compose restarts it `unless-stopped`, so it comes back after a reboot. That policy also restarts a container that
# failed, and every attempt on a database with tables writes a new pre-migrate dump, so a loop would fill the disk.
# So a container whose last attempt failed doesn't try again: it idles, unhealthy, until it's recreated. A failure still
# exits non-zero first, which is what stops `docker compose up` from starting web and worker. A container whose last
# attempt succeeded, back after a reboot, migrates again (nothing is pending, so nothing changes) without another dump.
migrate_and_stay_up() {
  mkdir -p "$state_dir"
  rm -f "$state_dir/ready"
  last="$(cat "$state_dir/last" 2>/dev/null || true)"
  if [ "$last" = failed ]; then
    echo "migrate: this container's migration failed before, so it won't try again; see its earlier log, then retry with: docker compose up -d --force-recreate migrate" >&2
    idle
  fi
  skip_backup=no
  if [ "$last" = ok ]; then
    skip_backup=yes
  fi
  # In a subshell with -e of its own: a failing step ends the attempt with its status, and the status is read here
  # rather than ending this script, which an `if` around it would do by switching -e off inside it.
  set +e
  (
    set -e
    MIGRATE_SKIP_BACKUP="$skip_backup" migrate
  )
  status=$?
  set -e
  if [ "$status" -ne 0 ]; then
    echo failed >"$state_dir/last"
    exit "$status"
  fi
  echo ok >"$state_dir/last"
  : >"$state_dir/ready"
  echo "migrate: done; staying up so the project shows as running"
  idle
}

role="${1:-web}"
case "$role" in
  web)
    # The standalone server reads PORT and HOSTNAME. Docker sets HOSTNAME to the container ID, which would make the
    # server listen only on the container's own address, not on loopback where the health check connects.
    export PORT="${APP_PORT:-3000}" HOSTNAME=0.0.0.0
    exec bun /app/web/apps/web/server.js
    ;;
  worker)
    exec bun /app/worker/worker.mjs
    ;;
  migrate)
    if [ "${2:-}" = --stay-up ]; then
      migrate_and_stay_up
    else
      migrate
    fi
    ;;
  *)
    exec "$@"
    ;;
esac
