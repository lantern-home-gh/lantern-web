#!/bin/sh
# scripts/lint.sh: ESLint over the repository, one workspace at a time, then Prettier. `bun run lint` runs it, by hand
# (scripts/run-checks.sh); CI doesn't.

# NOTE: one ESLint process per workspace, not `eslint .` over everything at once. The type-aware rules hold a
# workspace's whole program for the run (the web app's, with Next's and Prisma's types, peaks at about 6 GB), and one
# process over every workspace was killed for want of memory on CI's runner in every run since 2026-10-26, so main's
# e2e job never had a lint result (#1177). A process ends, and frees its program, before the next starts. The last run
# takes what's outside the workspaces: the root's configs, scripts/, and the E2E tests.
set -eu
cd "$(dirname "$0")/.."
# The binaries, for a run outside `bun run`.
PATH="$PWD/node_modules/.bin:$PATH"
export PATH

for workspace in apps/web apps/worker packages/core packages/shared; do
  echo "eslint $workspace"
  eslint --max-warnings 0 "$workspace"
done
echo "eslint (the rest)"
eslint --max-warnings 0 --ignore-pattern 'apps/**' --ignore-pattern 'packages/**' .
prettier --check .
