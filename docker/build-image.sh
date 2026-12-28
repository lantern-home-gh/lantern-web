#!/bin/sh
# docker/build-image.sh: builds the runtime image for one platform and pushes it by digest, with no tag, for deploy.yml
# and release.yml, whose last job tags the platforms' images together (docs/decisions/1059-arm64-images.md). It runs
# on a runner of the platform's own architecture, so nothing is emulated.
# Usage: docker/build-image.sh <amd64|arm64> <APP_VERSION> <APP_BUILD_SHA>
#   Pushes to $REGISTRY_IMAGE, already logged in, and appends `digest=sha256:...` to $GITHUB_OUTPUT. With DRY_RUN=true
#   it builds and pushes nothing. APP_CHANNEL is the image's release track, `next` for a beta's tag (release.yml) and
#   `stable` otherwise, the default, which deploy.yml's builds keep. SOURCE_MAPS=1 (release.yml) makes the browser's
#   source maps, which the image never holds (TEL-4); with SOURCE_MAPS_DIR set too, they're written there, beside their
#   chunks, from the same build, for the release to upload to GlitchTip.
set -eu
cd "$(dirname "$0")/.."
platform=$1
version=$2
commit=$3

# NOTE: a BuildKit container, because the daemon's own builder can't push by digest. It stays on the runner host with
# its cache, so the next job on that host, of any run, starts warm. Its name carries BuildKit's version, so changing
# the version makes a new one (docs/gitea.md, "Actions runner").
buildkit=v0.34.1
builder="lantern-image-$buildkit"
docker buildx inspect "$builder" >/dev/null 2>&1 \
  || docker buildx create --name "$builder" --driver docker-container \
    --driver-opt "image=moby/buildkit:$buildkit" >/dev/null
# Two jobs on one host may start it at once, and the second to try then finds the first's.
docker buildx inspect --bootstrap "$builder" >/dev/null || docker buildx inspect --bootstrap "$builder" >/dev/null

if [ "${DRY_RUN:-false}" = true ]; then
  output=type=cacheonly
else
  : "${REGISTRY_IMAGE:?Set the Actions variable REGISTRY_IMAGE (docs/deploy.md)}"
  output="type=image,name=$REGISTRY_IMAGE,push-by-digest=true,name-canonical=true,push=true"
fi
# The arm64 image is only built and pushed: its commit's types are checked by CI's checks and by the amd64 image's
# build, which the deploy goes out with, so its build skips Next.js's type check, about half its build step
# (docs/decisions/1287-arm64-build-only.md).
skip_type_check=
if [ "$platform" = arm64 ]; then skip_type_check=1; fi
metadata=$(mktemp)
docker buildx build --builder "$builder" --platform "linux/$platform" --file docker/Dockerfile --target runtime \
  --build-arg "APP_VERSION=$version" --build-arg "APP_BUILD_SHA=$commit" \
  --build-arg "APP_CHANNEL=${APP_CHANNEL:-stable}" --build-arg "LANTERN_SKIP_TYPE_CHECK=$skip_type_check" \
  --build-arg "LANTERN_SOURCE_MAPS=${SOURCE_MAPS:-}" \
  --output "$output" --metadata-file "$metadata" .
if [ -n "${SOURCE_MAPS_DIR:-}" ]; then
  # The same arguments, so the build stage comes from the cache the build above left in this builder: the maps are
  # that build's, for the chunks the image serves.
  docker buildx build --builder "$builder" --platform "linux/$platform" --file docker/Dockerfile --target source-maps \
    --build-arg "APP_VERSION=$version" --build-arg "APP_BUILD_SHA=$commit" \
    --build-arg "APP_CHANNEL=${APP_CHANNEL:-stable}" --build-arg "LANTERN_SKIP_TYPE_CHECK=$skip_type_check" \
    --build-arg "LANTERN_SOURCE_MAPS=${SOURCE_MAPS:-}" \
    --output "type=local,dest=$SOURCE_MAPS_DIR" .
fi
if [ "${DRY_RUN:-false}" != true ]; then
  # sed rather than a JSON tool, so the runner's job image needs only Docker with buildx.
  digest=$(sed -n 's/.*"containerimage\.digest": *"\(sha256:[0-9a-f]*\)".*/\1/p' "$metadata")
  : "${digest:?No digest in the build metadata}"
  echo "Pushed linux/$platform as $REGISTRY_IMAGE@$digest"
  echo "digest=$digest" >> "$GITHUB_OUTPUT"
fi
rm -f "$metadata"
