#!/bin/sh
# scripts/build-pi-image.sh: builds the Raspberry Pi display image with Raspberry Pi's pi-gen, from the stage in
# pi-image/stage-lantern on top of Raspberry Pi OS Lite (Trixie, arm64), with the display package installed in it.

# It needs Docker that can run privileged containers with loop devices (root Docker, not rootless), git, xz, bun, and
# about 30 GB of free disk; it takes about an hour. Writes the image, its checksum, and a Raspberry Pi Imager
# repository file to out/pi-image/, and the package it installed to out/display/ (docs/guide/displays.md, "Building").
# Usage: scripts/build-pi-image.sh <version> [<download url prefix>]
#   version: names the image, such as 1.2.0. The prefix is where the release will serve the files from, for the
#   Imager file (default: the file names alone, for a local repository).
#   LANTERN_ICON_SOURCE (optional): a Lantern instance's icon, such as https://lantern.example.com/icons/icon-192.png,
#   saved beside the image as lantern-display.png for Imager to show. The repository holds no binary images.
set -eu
cd "$(dirname "$0")/.."

version=${1:?Usage: scripts/build-pi-image.sh <version> [<download url prefix>]}
prefix=${2:-}

# pi-gen at the commit of Raspberry Pi's own 2026-10-06 Trixie arm64 release, pinned by hash: a tag can move.
PI_GEN_REPOSITORY=https://github.com/RPi-Distro/pi-gen.git
PI_GEN_COMMIT=b2cd98a9ee08a31ef7d0110ed09f2492bbd972ec

name="lantern-display-$version-arm64"
out=out/pi-image
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT INT TERM

git clone --quiet --branch arm64 "$PI_GEN_REPOSITORY" "$work/pi-gen"
git -C "$work/pi-gen" checkout --quiet "$PI_GEN_COMMIT"
cp -R pi-image/stage-lantern "$work/pi-gen/stage-lantern"
# The display package the stage installs, the same one a mini PC installs (scripts/build-display-package.sh).
scripts/build-display-package.sh "$version"
cp "out/display/lantern-display_${version}_all.deb" "$work/pi-gen/stage-lantern/01-display/files/lantern-display.deb"
# Only Lantern's image: stage2 (Lite) is built on but not exported.
touch "$work/pi-gen/stage2/SKIP_IMAGES"

# The first user's password is random and thrown away; the stage locks the account (pi-image/stage-lantern).
password=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
cat >"$work/pi-gen/config" <<CONFIG
IMG_NAME=$name
RELEASE=trixie
DEPLOY_COMPRESSION=xz
TARGET_HOSTNAME=lantern-display
FIRST_USER_NAME=lantern
FIRST_USER_PASS=$password
DISABLE_FIRST_BOOT_USER_RENAME=1
ENABLE_SSH=0
STAGE_LIST="stage0 stage1 stage2 stage-lantern"
CONFIG

(cd "$work/pi-gen" && ./build-docker.sh)

image=$(find "$work/pi-gen/deploy" -name '*.img.xz' | head -n 1)
[ -n "$image" ] || { echo "pi-gen made no image." >&2; exit 1; }
mkdir -p "$out"
cp "$image" "$out/$name.img.xz"
(cd "$out" && sha256sum "$name.img.xz" >"$name.img.xz.sha256")

# What Imager checks: the extracted image's size and checksum, and the download's.
extract_sha256=$(xz --decompress --stdout "$out/$name.img.xz" | sha256sum | cut -d ' ' -f 1)
extract_size=$(xz --decompress --stdout "$out/$name.img.xz" | wc -c)
download_sha256=$(cut -d ' ' -f 1 "$out/$name.img.xz.sha256")
download_size=$(wc -c <"$out/$name.img.xz")
if [ -n "${LANTERN_ICON_SOURCE:-}" ]; then
	curl --fail --silent --show-error --output "$out/lantern-display.png" "$LANTERN_ICON_SOURCE"
fi
bun scripts/pi-image-list.ts \
	--url "$prefix$name.img.xz" --icon "${prefix}lantern-display.png" \
	--extract-size "$extract_size" --extract-sha256 "$extract_sha256" \
	--download-size "$download_size" --download-sha256 "$download_sha256" \
	--version "$version" --date "$(date -u +%Y-%m-%d)" >"$out/lantern-display.json"
# An empty file would publish an Imager repository that lists nothing, so the build fails instead.
[ -s "$out/lantern-display.json" ] || { echo "pi-image-list.ts printed nothing." >&2; exit 1; }

echo "Built $out/$name.img.xz"
