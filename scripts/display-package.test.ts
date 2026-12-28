// display-package.test.ts: the display package (display-package/), built with dpkg-deb and inspected, and its launcher,
// service, and Chromium policies checked.

// The launcher opens the configured server's /display and the setup page for anything else, and turns the screens as
// `rotate=` says, again whenever one comes back unturned, with touch turned to match; Chromium's policies turn its
// background services off, the kiosk service runs unprivileged on the console even with no input devices, and the
// built package installs its files as root with every /etc file a conffile.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PACKAGE = new URL("../display-package/", import.meta.url).pathname;
const ROOT = join(PACKAGE, "root");
const LAUNCHER = join(ROOT, "usr/bin/lantern-display");
const UNIT = join(ROOT, "usr/lib/systemd/system/lantern-display.service");
const TOUCH_UNIT = join(ROOT, "usr/lib/systemd/system/lantern-display-touch.service");
const TURN_TOUCH = join(ROOT, "usr/lib/lantern-display/turn-touch");
const SETUP_PAGE = "file:///usr/share/lantern-display/setup.html";
const BUILD = new URL("display-package.sh", import.meta.url).pathname;

/**
 * Whether dpkg-deb is here to build with: in the test image (Debian), not on every host.
 *
 * @returns True when it runs.
 */
function hasDpkgDeb(): boolean {
  try {
    execFileSync("dpkg-deb", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * The address the launcher would open for a settings file.
 *
 * @param content - The file's text, or null for no file.
 * @returns What `lantern-display --print-url` prints.
 */
function urlFor(content: string | null): string {
  return launcherSays("--print-url", content);
}

/**
 * How far the launcher would turn the screens for a settings file.
 *
 * @param content - The file's text, or null for no file.
 * @returns What `lantern-display --print-rotation` prints.
 */
function rotationFor(content: string | null): string {
  return launcherSays("--print-rotation", content);
}

/**
 * What the launcher prints for one of its test flags and a settings file.
 *
 * @param flag - `--print-url` or `--print-rotation`.
 * @param content - The file's text, or null for no file.
 * @returns Its output, trimmed.
 */
function launcherSays(flag: string, content: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), "lantern-txt-"));
  const file = join(dir, "lantern.txt");
  if (content !== null) writeFileSync(file, content);
  return execFileSync("sh", [LAUNCHER, flag, file], { encoding: "utf8" }).trim();
}

/**
 * Where libinput's calibration matrix for a rotation takes a touch, as `turn-touch` writes it.
 *
 * @param rotation - The degrees.
 * @param point - The touch, each coordinate 0 to 1.
 * @returns The point the matrix gives.
 */
function touchAfter(rotation: number, point: readonly [number, number]): [number, number] {
  const printed = execFileSync("sh", [TURN_TOUCH, "--print-matrix", String(rotation)], {
    encoding: "utf8",
  });
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = printed.trim().split(" ").map(Number);
  const [x, y] = point;
  return [a * x + b * y + c, d * x + e * y + f];
}

describe("lantern-display (the launcher)", () => {
  it("opens the server's /display", () => {
    expect(urlFor("server=https://lantern.example.com\n")).toBe(
      "https://lantern.example.com/display",
    );
    expect(urlFor("# comment\n  server = http://192.168.1.20:3000/ \r\n")).toBe(
      "http://192.168.1.20:3000/display",
    );
  });

  it("opens the setup page without a usable server", () => {
    expect(urlFor(null)).toBe(SETUP_PAGE);
    expect(urlFor("server=\n")).toBe(SETUP_PAGE);
    expect(urlFor("server=ftp://example.com\n")).toBe(SETUP_PAGE);
    expect(urlFor("server=javascript:alert(1)\n")).toBe(SETUP_PAGE);
  });

  it("turns the screens a quarter, half, or three-quarter turn, and otherwise not at all", () => {
    expect(rotationFor("server=https://lantern.example.com\nrotate=90\n")).toBe("90");
    expect(rotationFor("  rotate = 270 \r\n")).toBe("270");
    expect(rotationFor("rotate=180\n")).toBe("180");
    for (const content of [null, "", "rotate=0\n", "rotate=45\n", "rotate=right\n"]) {
      expect(rotationFor(content), String(content)).toBe("0");
    }
  });

  // #1920: a monitor switched off and on came back to cage as a new screen at the normal transform, and stayed sideways
  // until the kiosk restarted, so the launcher checks the listing every few seconds and turns what isn't turned.
  it("turns again only the enabled screens that aren't turned", () => {
    const listing = [
      'HDMI-A-2 "ROW AAA (HDMI-A-2)"',
      "  Enabled: yes",
      "  Modes:",
      "    1920x1080 px, 60.000000 Hz (preferred, current)",
      "  Transform: normal",
      'DP-1 "Off (DP-1)"',
      "  Enabled: no",
      "  Transform: normal",
      'DP-2 "Turned (DP-2)"',
      "  Enabled: yes",
      "  Transform: 90",
      "",
    ].join("\n");
    const unturned = (degrees: string): string =>
      execFileSync("sh", [LAUNCHER, "--print-unturned", degrees], {
        input: listing,
        encoding: "utf8",
      }).trim();
    expect(unturned("90")).toBe("HDMI-A-2");
    expect(unturned("270").split("\n")).toEqual(["HDMI-A-2", "DP-2"]);
  });

  it("reads the Pi's boot partition first, then the package's own settings", () => {
    const launcher = readFileSync(LAUNCHER, "utf8");
    expect(launcher.indexOf("/boot/firmware/lantern.txt")).toBeLessThan(
      launcher.indexOf("/etc/lantern-display/lantern.txt"),
    );
  });
});

// wlroots turns touch with the screen only for a touch panel mapped to it, which cage leaves unmapped, so a turned
// portrait screen took touches as if it were still landscape. The matrix must do what wlroots' transform does.
describe("turn-touch (touch turned with the screen)", () => {
  const corners = [
    [0, 0],
    [1, 0],
    [0, 1],
    [0.25, 0.75],
  ] as const;

  it("turns touches as wlroots' 90, 180, and 270 transforms turn the picture", () => {
    for (const [x, y] of corners) {
      expect(touchAfter(90, [x, y])).toEqual([1 - y, x]);
      expect(touchAfter(180, [x, y])).toEqual([1 - x, 1 - y]);
      expect(touchAfter(270, [x, y])).toEqual([y, 1 - x]);
    }
  });

  it("writes no matrix for no turn", () => {
    expect(
      execFileSync("sh", [TURN_TOUCH, "--print-matrix", "0"], { encoding: "utf8" }).trim(),
    ).toBe("");
  });

  it("runs as root before each start of the kiosk", () => {
    const unit = readFileSync(UNIT, "utf8");
    expect(unit).toMatch(/^Wants=.*\blantern-display-touch\.service\b/m);
    expect(unit).toMatch(/^After=.*\blantern-display-touch\.service\b/m);
    const touch = readFileSync(TOUCH_UNIT, "utf8");
    expect(touch).toMatch(/^Type=oneshot$/m);
    expect(touch).not.toMatch(/^RemainAfterExit=/m);
    expect(touch).not.toMatch(/^User=/m);
    expect(touch).toMatch(/^ExecStart=\/usr\/lib\/lantern-display\/turn-touch$/m);
  });
});

describe("the package's files", () => {
  it("turns Chromium's background services off (SPEC Section 9)", () => {
    const policy = JSON.parse(
      readFileSync(join(ROOT, "etc/chromium/policies/managed/lantern.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(policy).toMatchObject({
      MetricsReportingEnabled: false,
      SyncDisabled: true,
      BrowserSignin: 0,
      TranslateEnabled: false,
      SafeBrowsingProtectionLevel: 0,
      ComponentUpdatesEnabled: false,
    });
  });

  it("runs the kiosk as its own user on the console, restarting it whenever it exits", () => {
    const unit = readFileSync(UNIT, "utf8");
    expect(unit).toMatch(/^User=lantern-display$/m);
    expect(unit).toMatch(/^StateDirectory=lantern-display$/m);
    expect(unit).toMatch(/^TTYPath=\/dev\/tty1$/m);
    expect(unit).toMatch(/^Restart=always$/m);
    expect(unit).toMatch(/^ExecStart=\/usr\/bin\/cage .* \/usr\/bin\/lantern-display$/m);
  });

  // wlroots 0.18 (Debian trixie) refuses to start without input devices, so a Pi with only a monitor, MagicMirror
  // style, never showed the display (#266).
  it("starts the compositor with no input devices attached", () => {
    expect(readFileSync(UNIT, "utf8")).toMatch(/^Environment=WLR_LIBINPUT_NO_DEVICES=1$/m);
  });

  it("has maintainer scripts the shell can read", () => {
    for (const script of ["config", "postinst", "prerm", "postrm"]) {
      expect(() => {
        execFileSync("sh", ["-n", join(PACKAGE, "DEBIAN", script)]);
      }, script).not.toThrow();
    }
    expect(() => {
      execFileSync("sh", ["-n", TURN_TOUCH]);
    }).not.toThrow();
  });
});

describe.skipIf(!hasDpkgDeb())("the built package", () => {
  const out = mkdtempSync(join(tmpdir(), "lantern-display-"));
  const deb = () => execFileSync("sh", [BUILD, "1.2.0", out], { encoding: "utf8" }).trim();

  it("is lantern-display, for every architecture, at the version asked for", () => {
    const path = deb();
    expect(path).toBe(join(out, "lantern-display_1.2.0_all.deb"));
    const field = (name: string) =>
      execFileSync("dpkg-deb", ["--field", path, name], { encoding: "utf8" }).trim();
    expect(field("Package")).toBe("lantern-display");
    expect(field("Version")).toBe("1.2.0");
    expect(field("Architecture")).toBe("all");
    expect(field("Depends")).toMatch(/\bcage\b.*\bchromium\b.*\bunattended-upgrades\b/);
    expect(field("Depends")).toMatch(/\bwlr-randr\b/);
  });

  it("installs its files as root, the launcher and the touch step executable, and every /etc file as a conffile", () => {
    const path = deb();
    const listing = execFileSync("dpkg-deb", ["--contents", path], { encoding: "utf8" })
      .trim()
      .split("\n")
      .map((line) => line.split(/\s+/));
    const files = listing.filter(([mode]) => mode?.startsWith("-"));
    expect(files.length).toBeGreaterThan(5);
    for (const [mode, owner, , , , name] of files) {
      expect(owner, name).toBe("root/root");
      const executable = ["./usr/bin/lantern-display", "./usr/lib/lantern-display/turn-touch"];
      expect(mode, name).toBe(executable.includes(name ?? "") ? "-rwxr-xr-x" : "-rw-r--r--");
    }
    const conffiles = execFileSync("dpkg-deb", ["--info", path, "conffiles"], { encoding: "utf8" })
      .trim()
      .split("\n");
    const etc = files.map((file) => file[5] ?? "").filter((name) => name.startsWith("./etc/"));
    expect(conffiles.toSorted()).toEqual(etc.map((name) => name.slice(1)).toSorted());
  });

  it("refuses a version Debian wouldn't take", () => {
    expect(() => execFileSync("sh", [BUILD, "v1.2.0", out], { stdio: "pipe" })).toThrow();
  });
});
