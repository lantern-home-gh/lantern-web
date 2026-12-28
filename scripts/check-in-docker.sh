#!/bin/sh
# scripts/check-in-docker.sh: runs the checks (lint, Prettier, typecheck, headers, production build, unit, integration,
# and E2E tests) in the test stack, docker-compose.test.yml, then removes it but for a warm test image. CI runs it too.
# Usage: scripts/check-in-docker.sh [script ...]   runs the named package.json scripts (default: what CI's checks job
# runs: Prettier, typecheck, headers, and unit and integration tests), reporting every failure rather than stopping at
# the first, and exits non-zero if any failed. `scripts/check-in-docker.sh lint build e2e` runs the rest, which CI never
# runs (docs/decisions/1536-no-e2e-in-ci.md). With E2E_RESULTS_DIR set, the E2E tests' test-results/ is copied there.
set -eu
cd "$(dirname "$0")/.."

# A project of its own for every run, so parallel runs (several checkouts, CI jobs sharing a Docker host) never collide.
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-test-$$}"

# The test image this run builds, under the name Compose gives a built service without an `image:` field
# (<project>-<service>), and the one test image kept on the Docker host between runs (keep_warm, below).
test_image="$COMPOSE_PROJECT_NAME-test"
warm_image=lantern-test:warm

# The container the checks run in, named so cleanup can copy the E2E tests' results out of it before removing it.
checks_container="$COMPOSE_PROJECT_NAME-checks"

# The E2E tests need the runtime image and the browsers, whose services are in the e2e profile. Building and unpacking
# them takes a while, so the profile is on only when the E2E tests are among the checks.
case " $* " in
  *" e2e "* | *" e2e:a11y "*) export COMPOSE_PROFILES=e2e ;;
esac

compose() {
  docker compose --file docker-compose.test.yml "$@"
}

# Remove the containers, network, volumes, and the images built for the run whether the checks pass, fail, or are
# interrupted. Docker's build cache keeps the next build fast, and the warm image (below) keeps the test image's layers
# unpacked.
cleanup() {
  # With E2E_RESULTS_DIR set, Playwright's test-results/, in the test image's /app, goes there first, relative to the
  # checkout: a trace for each failed test, with its page snapshots. `docker cp` goes through the Docker daemon, so it
  # works with a remote one, where a bind mount wouldn't reach the checkout. Without the E2E tests there's nothing to
  # copy, and the copy never fails the run.
  if [ -n "${E2E_RESULTS_DIR:-}" ]; then
    docker cp "$checks_container:/app/test-results/." "$E2E_RESULTS_DIR" >/dev/null 2>&1 || true
  fi
  # Before `down`, which can't remove the stack's volume while this stopped container still holds it.
  docker rm --force "$checks_container" >/dev/null 2>&1 || true
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  # NOTE: the images built for the run are removed by their names, not with `down --rmi local`, which also removes the
  # other names of an image Compose built, the warm one among them. Removing a name deletes the image only when no other
  # name is left, so the test image stays while it's the warm one. They're the images of the services with a `build:`
  # in docker-compose.test.yml: the test image, the browsers, and the runtime image under test.
  docker image rm "$test_image" "$COMPOSE_PROJECT_NAME-browsers" "lantern-e2e:$COMPOSE_PROJECT_NAME" >/dev/null 2>&1 \
    || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# Keeps the test image just built as the Docker host's one warm image, in place of the last run's. With the containerd
# image store, which CI's runner hosts use, a build unpacks each layer of its image that no other image on the host has
# unpacked, and removing an image deletes its unpacked layers. Without a warm image, each run would unpack the whole
# 2.3 GB test image again (about 25 s in CI), though only its source layers changed. Kept warm, the base, dependency,
# and tool layers stay unpacked, and the next run unpacks only what changed (docs/decisions/1087-checks-stack.md). It
# never fails the run: the image is only a cache.
keep_warm() {
  built=$(docker image inspect --format '{{.Id}}' "$test_image" 2>/dev/null) || return 0
  if [ "$(docker image inspect --format '{{.Id}}' "$warm_image" 2>/dev/null || true)" = "$built" ]; then
    return 0
  fi
  # NOTE: the old name is removed and then the new image tagged, never retagged in one step: moving a tag leaves the
  # image it named behind, untagged, when nothing else names it, so images would pile up on the host. Removing the name
  # deletes the previous image only when nothing else names it; a parallel run still using it holds it by its own name,
  # and removes it at its end. A parallel run that tagged its image in between keeps the name.
  docker image rm "$warm_image" >/dev/null 2>&1 || true
  docker image inspect "$warm_image" >/dev/null 2>&1 || docker tag "$test_image" "$warm_image" >/dev/null 2>&1 || true
}

# Every image the run needs, the runtime image included, is built before anything starts.
# NOTE: one image at a time, not `compose build` for all of them at once. The runtime image's `bun run build` runs
# Next's type check, which needs a few gigabytes on its own; built beside the test image and the browsers, it was killed
# for want of memory on CI's runner, and main's e2e job failed without running a test (#1177). The runtime image and the
# browsers are in the e2e profile, so they build only when it's on.
compose build test
if [ "${COMPOSE_PROFILES:-}" = e2e ]; then
  compose build browsers
  compose build migrate-first
fi
keep_warm

# --use-aliases: the test container joins the network as `test`, so the app can fetch the calendar feed an E2E test
# serves from it (e2e/calendar-subscriptions.spec.ts; the stack allowlists `test` in APP_ALLOW_PRIVATE_FETCH).
#
# Named, and removed by cleanup rather than by --rm, so the E2E tests' results can be copied out of it once it exits.
# NOTE: one left by a run that was killed before its cleanup (a CI job re-run keeps its run's project name) is removed
# first, or its name would stop this one.
docker rm --force "$checks_container" >/dev/null 2>&1 || true
compose run --name "$checks_container" --use-aliases test scripts/run-checks.sh "$@"
