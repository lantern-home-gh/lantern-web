#!/bin/sh
# scripts/guide-screens.sh: the guides' pictures of the demo household (docs/guide/*/images/), from a local stack of this
# checkout and Chromium in Playwright's image. Run on asking, after a screen a guide shows changes; it isn't a test.

# Usage: scripts/guide-screens.sh up        (builds and starts the stack, and waits for it: a few minutes the first time)
#        scripts/guide-screens.sh capture   (signs in as the demo admin and saves the pictures, through
#                                            scripts/guide-screens.mjs)
#        scripts/guide-screens.sh down      (stops the stack and deletes its own volumes, demo data and all)
# The stack is docker-compose.local.yml as Compose project GUIDE_SCREENS_PROJECT (lantern-guide-screens by default) on
# host port GUIDE_SCREENS_PORT (3300 by default), so it runs beside other stacks; the browser reaches the app inside the
# web container, at port 3000, whichever host port it has. Run `bun install` first: the capture runs from this
# checkout's own node_modules, mounted into Playwright's image. lantern-site's scripts/screens.sh is its model; nothing
# compares against these pictures (docs/decisions/1923-guide-screens.md).
set -eu
cd "$(dirname "$0")/.."
project="${GUIDE_SCREENS_PROJECT:-lantern-guide-screens}"
port="${GUIDE_SCREENS_PORT:-3300}"

compose() {
  COMPOSE_PROJECT_NAME=$project APP_LOCAL_PORT=$port docker compose -f docker-compose.local.yml "$@"
}

case "${1:-}" in
  up)
    compose up -d --build
    # The web role answers once migrations have run; the worker seeds the demo household into the empty database.
    tries=0
    until curl -fsS -o /dev/null "http://localhost:$port/api/v1/version"; do
      tries=$((tries + 1))
      [ "$tries" -lt 150 ] || { echo "The stack didn't answer in five minutes." >&2; exit 1; }
      sleep 2
    done
    echo "The stack is up."
    ;;
  capture)
    # The worker logs the demo admin's login once, when it seeds; the capture signs in with it.
    login=$(compose logs worker | sed -n 's/.*"email":"\([^"]*\)","password":"\([^"]*\)".*/\1 \2/p' | head -1)
    [ -n "$login" ] || { echo "No demo login in the worker's log: run 'up' on an empty stack." >&2; exit 1; }
    # The browser shares the web container's network, so the app is at its own localhost:3000, and APP_ORIGIN is the
    # base URL its writes must come from; Chromium needs more shared memory than Docker's 64 MB for large pictures.
    docker run --rm --init --shm-size=1g --network "container:$project-web-1" -v "$PWD:/w" -w /w \
      -e DEMO_EMAIL="${login% *}" -e DEMO_PASSWORD="${login#* }" -e APP_ORIGIN="http://localhost:$port" \
      mcr.microsoft.com/playwright:v1.63.0-noble node scripts/guide-screens.mjs
    ;;
  down)
    compose down --volumes
    ;;
  *)
    echo "Usage: scripts/guide-screens.sh up|capture|down" >&2
    exit 2
    ;;
esac
