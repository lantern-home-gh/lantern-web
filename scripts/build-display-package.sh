#!/bin/sh
# scripts/build-display-package.sh: builds the display package (docs/guide/displays.md) in the repository's Debian-based
# Bun image, so any machine with Docker can, unprivileged; writes it and its checksum to out/display/.
# Usage: scripts/build-display-package.sh <version>
#   version: such as 1.2.0, as the release is named.
set -eu
cd "$(dirname "$0")/.."

version=${1:?Usage: scripts/build-display-package.sh <version>}
out=out/display
mkdir -p "$out"

# The image the app's own Dockerfile starts from: Debian, so dpkg-deb is there. The checkout is read-only inside it,
# and the package comes back on stdout, so the file here is the caller's own, with rootful Docker or rootless.
name="lantern-display_${version}_all.deb"
docker run --rm --volume "$PWD:/src:ro" --workdir /src oven/bun:1.4.3-slim \
	sh -c 'scripts/display-package.sh "$1" /tmp/out >/dev/null && cat "/tmp/out/lantern-display_$1_all.deb"' \
	sh "$version" >"$out/$name.part"
mv "$out/$name.part" "$out/$name"
(cd "$out" && sha256sum "$name" >"$name.sha256")
echo "Built $out/$name"
