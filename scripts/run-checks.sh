#!/bin/sh
# scripts/run-checks.sh: runs package.json scripts one after another, reporting every failure rather than stopping at
# the first. The test image runs it. Usage: scripts/run-checks.sh [script ...] (default: CI's checks job's set).
set -u

failed=""
# The default is what CI's checks job runs on every pull request and push; lint, build, and e2e run only by hand
# (docs/decisions/1536-no-e2e-in-ci.md).
for script in ${*:-format:check typecheck check-headers test}; do
  # Collapsible log sections in Gitea Actions; plain lines locally.
  echo "::group::bun run $script"
  bun run "$script" || failed="$failed $script"
  echo "::endgroup::"
done

if [ -n "$failed" ]; then
  echo "Failed:$failed" >&2
  exit 1
fi
