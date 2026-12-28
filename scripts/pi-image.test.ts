// pi-image.test.ts: the Raspberry Pi display image's definition, checked without building it (the build needs root
// Docker; docs/guide/displays.md).

// The stage's scripts are executable, it installs the display package (scripts/display-package.test.ts checks the
// package), the boot partition's settings file opens the setup page until a server is set, and the Imager file is
// complete.

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { imagerList } from "./pi-image-list.ts";

const STAGE = new URL("../pi-image/stage-lantern/", import.meta.url).pathname;
const FILES = join(STAGE, "01-display/files");
const LAUNCHER = new URL("../display-package/root/usr/bin/lantern-display", import.meta.url)
  .pathname;
const LIST_SCRIPT = join(import.meta.dirname, "pi-image-list.ts");

describe("the image's stage", () => {
  it("has executable stage scripts", () => {
    for (const path of ["prerun.sh", "01-display/00-run.sh"]) {
      expect(statSync(join(STAGE, path)).mode & 0o111, path).not.toBe(0);
    }
  });

  it("installs the display package, unattended", () => {
    const run = readFileSync(join(STAGE, "01-display/00-run.sh"), "utf8");
    expect(run).toMatch(/files\/lantern-display\.deb/);
    expect(run).toMatch(
      /DEBIAN_FRONTEND=noninteractive apt-get install --yes \/tmp\/lantern-display\.deb/,
    );
  });

  it("ships a boot partition settings file that opens the setup page until a server is set", () => {
    expect(
      execFileSync("sh", [LAUNCHER, "--print-url", join(FILES, "lantern.txt")], {
        encoding: "utf8",
      }).trim(),
    ).toBe("file:///usr/share/lantern-display/setup.html");
  });

  it("ships it turning nothing until the household sets a rotation", () => {
    expect(
      execFileSync("sh", [LAUNCHER, "--print-rotation", join(FILES, "lantern.txt")], {
        encoding: "utf8",
      }).trim(),
    ).toBe("0");
  });
});

describe("imagerList", () => {
  it("lists the image with what Imager requires, for the Pi 4 and 5, with cloud-init customisation", () => {
    const list = imagerList({
      url: "https://example.com/lantern-display-1.0.0-arm64.img.xz",
      icon: "https://example.com/lantern-display.png",
      version: "1.0.0",
      date: "2026-10-19",
      extractSize: 3_000_000_000,
      extractSha256: "a".repeat(64),
      downloadSize: 600_000_000,
      downloadSha256: "b".repeat(64),
    }) as { os_list: Record<string, unknown>[] };
    expect(list.os_list).toHaveLength(1);
    expect(list.os_list[0]).toMatchObject({
      name: "Lantern display",
      url: "https://example.com/lantern-display-1.0.0-arm64.img.xz",
      icon: "https://example.com/lantern-display.png",
      extract_size: 3_000_000_000,
      extract_sha256: "a".repeat(64),
      image_download_size: 600_000_000,
      release_date: "2026-10-19",
      init_format: "cloudinit-rpi",
      devices: ["pi5-64bit", "pi4-64bit"],
    });
  });

  // The script compared its percent-encoded URL with the raw path it was run from, so from a folder with a space in
  // its name it printed nothing, and the build published an empty Imager file (#1382).
  it("prints the file when run from a folder with a space in its name", () => {
    const folder = mkdtempSync(join(tmpdir(), "pi image "));
    try {
      const script = join(folder, "pi-image-list.ts");
      copyFileSync(LIST_SCRIPT, script);
      const printed = execFileSync(
        process.execPath,
        [
          script,
          ...["--url", "lantern-display-1.0.0-arm64.img.xz", "--icon", "lantern-display.png"],
          ...["--version", "1.0.0", "--date", "2026-10-19"],
          ...["--extract-size", "3000", "--extract-sha256", "a".repeat(64)],
          ...["--download-size", "600", "--download-sha256", "b".repeat(64)],
        ],
        { encoding: "utf8" },
      );
      const list = JSON.parse(printed) as { os_list: Record<string, unknown>[] };
      expect(list.os_list[0]).toMatchObject({
        url: "lantern-display-1.0.0-arm64.img.xz",
        extract_size: 3000,
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
