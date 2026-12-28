# The display package

`lantern-display`, the Debian package that makes a machine a Lantern wall display (SPEC DSP-10; `docs/guide/wall/mini-pc.md`). `scripts/build-display-package.sh <version>` builds it; `scripts/display-package.test.ts` checks it.

- `root/` is the package's files, laid out as they install. Each has a header saying what it's for, except these, which can't hold comments:
  - `etc/chromium/policies/managed/lantern.json`: Chromium's policies, which turn off its background services (metrics, sync, sign-in, translation, Safe Browsing, search suggestions, component updates, casting), so the browser connects only to the Lantern server (SPEC Section 9).
- `DEBIAN/` is the package's control area:
  - `control`: the package's name, dependencies, and description. Its `Version` is a placeholder; the build sets it.
  - `conffiles`: every file under `root/etc/`, which dpkg keeps when someone has changed it. The test checks that the list matches.
  - `templates`: the debconf questions: the server's address, and the screen's rotation (asked by `dpkg-reconfigure`, and by an install only at medium priority).
  - `config`, `postinst`, `prerm`, `postrm`: the maintainer scripts. Each has a header.

The Raspberry Pi image (`pi-image/stage-lantern/`) installs this package and adds what is the Pi's own.
