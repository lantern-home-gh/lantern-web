#!/bin/sh
# docker/build-demo-image.sh: builds the browser demo's image (docker/Dockerfile's demo stage) for amd64 and pushes it
# as <image>:<tag>, for deploy.yml's demo job (SITE-6, docs/decisions/1300-demo-deploy.md).
# Usage: docker/build-demo-image.sh <image> <tag> <APP_VERSION> <APP_BUILD_SHA>
#   Already logged in to the registry. Prints the pushed digest, which a rollback pins. With DRY_RUN=true it builds
#   and pushes nothing.
set -eu
cd "$(dirname "$0")/.."
image=$1
tag=$2
version=$3
commit=$4
# The same BuildKit container as docker/build-image.sh's, so a runner that just built the runtime image reuses its
# dependency and source layers, which the demo's build starts from.
buildkit=v0.34.1
builder="lantern-image-$buildkit"
docker buildx inspect "$builder" >/dev/null 2>&1 \
  || docker buildx create --name "$builder" --driver docker-container \
    --driver-opt "image=moby/buildkit:$buildkit" >/dev/null
docker buildx inspect --bootstrap "$builder" >/dev/null || docker buildx inspect --bootstrap "$builder" >/dev/null
if [ "${DRY_RUN:-false}" = true ]; then
  output=type=cacheonly
else
  output="type=image,name=$image:$tag,push=true"
fi
# amd64 alone: the files are the same on any machine, and the environments that serve them are amd64.
metadata=$(mktemp)
docker buildx build --builder "$builder" --platform linux/amd64 --file docker/Dockerfile --target demo \
  --build-arg "APP_VERSION=$version" --build-arg "APP_BUILD_SHA=$commit" \
  --output "$output" --metadata-file "$metadata" .
if [ "${DRY_RUN:-false}" != true ]; then
  # sed rather than a JSON tool, so the runner's job image needs only Docker with buildx.
  digest=$(sed -n 's/.*"containerimage\.digest": *"\(sha256:[0-9a-f]*\)".*/\1/p' "$metadata")
  echo "Pushed the demo as $image:$tag; to roll back to it, pin $image@${digest:-unknown}"
fi
rm -f "$metadata"
