#!/bin/sh
# scripts/display-package.sh: builds the display package, lantern-display_<version>_all.deb, from display-package/
# with dpkg-deb, unprivileged; anywhere Debian's dpkg is, such as the test image and build-display-package.sh's.
# Usage: scripts/display-package.sh <version> <output directory>
#   version: a Debian version starting with a digit, such as 1.2.0 or 1.2.0~dev3. Prints the package's path.
set -eu
cd "$(dirname "$0")/.."

version=${1:?Usage: scripts/display-package.sh <version> <output directory>}
out=${2:?Usage: scripts/display-package.sh <version> <output directory>}
case "$version" in
[0-9]*) ;;
*)
	echo "A Debian version starts with a digit: $version" >&2
	exit 1
	;;
esac

tree=$(mktemp -d)
trap 'rm -rf "$tree"' EXIT INT TERM
cp -R display-package/root/. "$tree/"
cp -R display-package/DEBIAN "$tree/DEBIAN"
sed -i "s/^Version: .*/Version: $version/" "$tree/DEBIAN/control"

# Modes as the package installs them, whatever the checkout's umask: directories and files readable by everyone, and
# only the launcher, the touch step, and the maintainer scripts executable. --root-owner-group makes root their owner.
find "$tree" -type d -exec chmod 755 {} +
find "$tree" -type f -exec chmod 644 {} +
chmod 755 "$tree/usr/bin/lantern-display" "$tree/usr/lib/lantern-display/turn-touch" \
	"$tree/DEBIAN/config" "$tree/DEBIAN/postinst" "$tree/DEBIAN/prerm" "$tree/DEBIAN/postrm"

mkdir -p "$out"
package="$out/lantern-display_${version}_all.deb"
dpkg-deb --root-owner-group -Zxz --build "$tree" "$package" >/dev/null
echo "$package"
