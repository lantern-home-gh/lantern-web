// whats-new.ts: What's new after an upgrade: each release's entry, how releases compare, which entries a device shows
// once, and the last release this device saw, kept in localStorage.

// The words live in messages/en.json under `app.whatsNew.versions`, one object per release whose key is the version
// with its dots made underscores (`versionKey`), since a dot separates a message key's parts. An entry names its items
// by their full keys, which the type below checks against en.json, so a missing word fails the typecheck.

import type { OnboardingStage } from "@app/shared";
import type en from "../../messages/en.json";

/** The releases' words in en.json. */
type VersionWords = (typeof en)["app"]["whatsNew"]["versions"];

/** An item's key under `app.whatsNew.versions`: `<versionKey>.<item>`, one that en.json has. */
export type WhatsNewItemKey = {
  [V in keyof VersionWords]: `${V}.${Extract<keyof VersionWords[V], string>}`;
}[keyof VersionWords];

/** One release's entry: what changed for families, a few short items. */
export interface WhatsNewEntry {
  /** The release, as `X.Y.Z` or `X.Y.Z-beta.N`. */
  readonly version: string;
  /** Its items' keys under `app.whatsNew.versions`, in the order they show. */
  readonly items: readonly WhatsNewItemKey[];
}

/** Every release's entry, newest first. A release with nothing to tell families has none. */
export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    version: "1.0.0-beta.10",
    items: [
      "1_0_0-beta_10.comments",
      "1_0_0-beta_10.recipes",
      "1_0_0-beta_10.skip",
      "1_0_0-beta_10.receipts",
      "1_0_0-beta_10.holiday",
    ],
  },
  {
    version: "1.0.0-beta.9",
    items: [
      "1_0_0-beta_9.choresWeek",
      "1_0_0-beta_9.picture",
      "1_0_0-beta_9.planAhead",
      "1_0_0-beta_9.budget",
      "1_0_0-beta_9.themes",
    ],
  },
  {
    version: "1.0.0-beta.7",
    items: ["1_0_0-beta_7.month"],
  },
  {
    version: "1.0.0-beta.6",
    items: [
      "1_0_0-beta_6.home",
      "1_0_0-beta_6.merchants",
      "1_0_0-beta_6.ratings",
      "1_0_0-beta_6.refresh",
    ],
  },
  {
    version: "1.0.0-beta.5",
    items: ["1_0_0-beta_5.home", "1_0_0-beta_5.themes", "1_0_0-beta_5.quickAdd"],
  },
  {
    version: "1.0.0-beta.4",
    items: [
      "1_0_0-beta_4.phone",
      "1_0_0-beta_4.chores",
      "1_0_0-beta_4.leftovers",
      "1_0_0-beta_4.theme",
      "1_0_0-beta_4.screensaver",
    ],
  },
  {
    version: "1.0.0-beta.3",
    items: ["1_0_0-beta_3.budget", "1_0_0-beta_3.imports", "1_0_0-beta_3.iphone"],
  },
  {
    version: "1.0.0-beta.2",
    items: ["1_0_0-beta_2.calendar", "1_0_0-beta_2.version"],
  },
  {
    version: "1.0.0-beta.1",
    items: [
      "1_0_0-beta_1.welcome",
      "1_0_0-beta_1.calendar",
      "1_0_0-beta_1.offline",
      "1_0_0-beta_1.fixes",
      "1_0_0-beta_1.whatsNew",
    ],
  },
];

/**
 * The key a release's words sit under in en.json: the version with its dots made underscores, since next-intl reads a
 * dot as a step into a nested message.
 *
 * @param version - The release, such as `1.0.0-beta.1`.
 * @returns Such as `1_0_0-beta_1`.
 */
export function versionKey(version: string): string {
  return version.replaceAll(".", "_");
}

/** A release's version, read: `X.Y.Z`, optionally with a prerelease `-label.N`. */
interface ReleaseVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** The prerelease, such as `beta` and 1; null for the release itself. */
  readonly pre: { readonly label: string; readonly number: number } | null;
}

// SemVer's numbers have no leading zeros; a prerelease here is one lowercase word and a number, as releases are cut.
const RELEASE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-z]+)\.(0|[1-9]\d*))?$/;

/**
 * Reads a release's version.
 *
 * @param version - Such as `1.0.0` or `1.0.0-beta.1`.
 * @returns Its parts, or null for anything else, such as `dev` or `main-<sha>` from a build of a branch.
 */
function parseRelease(version: string): ReleaseVersion | null {
  const match = RELEASE_VERSION.exec(version);
  if (match === null) return null;
  const [, major, minor, patch, label, number] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: label === undefined ? null : { label, number: Number(number) },
  };
}

/**
 * Compares two releases as SemVer orders them, prereleases included: by their numbers, then a prerelease before its
 * release (`1.0.0-beta.2` before `1.0.0`), then prereleases by their word (`alpha`, `beta`, `rc`) and number.
 *
 * NOTE: a local copy until the shared `compareReleases` (packages/shared, src/release-version.ts) reaches dev; then
 * this can go and What's new use that one.
 *
 * @param a - A version.
 * @param b - Another.
 * @returns Negative when `a` comes first, positive when `b` does, 0 when equal; null when either isn't a release.
 */
export function compareReleases(a: string, b: string): number | null {
  const x = parseRelease(a);
  const y = parseRelease(b);
  if (x === null || y === null) return null;
  const difference =
    [x.major - y.major, x.minor - y.minor, x.patch - y.patch].find((part) => part !== 0) ?? 0;
  if (difference !== 0) return Math.sign(difference);
  if (x.pre === null || y.pre === null) return (x.pre === null ? 1 : 0) - (y.pre === null ? 1 : 0);
  if (x.pre.label !== y.pre.label) return x.pre.label < y.pre.label ? -1 : 1;
  return Math.sign(x.pre.number - y.pre.number);
}

/**
 * The release What's new speaks for: the earlier of the server's and this bundle's. The words come with the bundle, so
 * one older than the server (the phone app's, or a tab left open across an upgrade, which reads the new release once
 * its queries refetch) can't tell what the server's release brought: it speaks for its own, and records only that, so
 * the newer bundle still shows the rest. One newer than the server tells only what the server runs.
 *
 * @param server - The server's release, from `GET /version`.
 * @param bundle - This bundle's own, baked in at build time.
 * @returns The earlier release, or null when either isn't one (a build of a branch, such as `dev`).
 */
export function speakingRelease(server: string, bundle: string): string | null {
  const order = compareReleases(server, bundle);
  if (order === null) return null;
  return order <= 0 ? server : bundle;
}

/** What a device does about What's new when the app loads. */
export interface WhatsNewPlan {
  /** The entries to show, newest first; none to show nothing. */
  readonly entries: readonly WhatsNewEntry[];
  /** The release to record as seen: at once with no entries, once the sheet closes otherwise; null for none. */
  readonly record: string | null;
}

/** Nothing to show and nothing to record. */
const NOTHING: WhatsNewPlan = { entries: [], record: null };

/**
 * Which entries a device shows, given the last release it saw and the one running.
 *
 * - A build of a branch (`dev`, `main-<sha>`) isn't a release: nothing shows and nothing is recorded, so the release
 *   after it still shows what it brought.
 * - A device's first visit, with nothing stored (or something that isn't a release), records the running release and
 *   shows nothing: a new person gets the welcome instead (SET-6), and every release before today is news to nobody.
 *   Someone who has used Lantern before (`returning`) sees the running release's own entry, though: their devices may
 *   only ever have run builds that weren't releases (#1674), or the device is new to them.
 * - The same release, or an older one after a rollback, shows nothing and keeps the newer one recorded, so going back
 *   up doesn't show that release again.
 * - Otherwise every entry after the last seen, up to and including the running release, newest first: an upgrade that
 *   skipped releases shows what each of them brought.
 *
 * @param lastSeen - The release this device last saw (`readSeenRelease`), or null for none.
 * @param running - The release running, as {@link speakingRelease} gives it from the server's and the bundle's.
 * @param entries - The entries, newest first; {@link WHATS_NEW} by default.
 * @param returning - Whether the person has used Lantern before: their first run is done (`useOnboardingStage`).
 * @returns The entries to show and the release to record.
 */
export function planWhatsNew(
  lastSeen: string | null,
  running: string,
  entries: readonly WhatsNewEntry[] = WHATS_NEW,
  returning = false,
): WhatsNewPlan {
  if (parseRelease(running) === null) return NOTHING;
  const order = lastSeen === null ? null : compareReleases(running, lastSeen);
  if (lastSeen === null || order === null) {
    const own = returning
      ? entries.filter((entry) => compareReleases(entry.version, running) === 0)
      : [];
    return { entries: own, record: running };
  }
  if (order <= 0) return NOTHING;
  return {
    entries: entries.filter(
      (entry) =>
        (compareReleases(entry.version, lastSeen) ?? 0) > 0 &&
        (compareReleases(entry.version, running) ?? 1) <= 0,
    ),
    record: running,
  };
}

/** What decides whether What's new may open by itself, once it has entries to show. */
export interface WhatsNewGates {
  /** Whether the app runs as the browser demo, whose server is the visitor's own and never upgrades. */
  readonly demo: boolean;
  /** Whether `/me` and `/version` both came from the server during this page load, not from the offline cache. */
  readonly confirmed: boolean;
  /** The person's onboarding stage (`useOnboardingStage`), or null for none. */
  readonly stage: OnboardingStage | null;
  /** Whether the HTTPS notice (SET-5) is open, or still to be decided. */
  readonly insecureNoticeOpen: boolean;
}

/**
 * Whether What's new may open by itself. It's one more modal, so it never stacks on another or interrupts a first run:
 * - never in the browser demo;
 * - only once `/me` and the running release came from the server during this page load, so a stale offline cache never
 *   opens it, and offline it waits;
 * - not while the welcome is open or due (stage `welcome`): it waits until the welcome has closed;
 * - not while the HTTPS notice is open.
 *
 * The app's frame alone mounts it, so a display never shows it.
 *
 * @param gates - The demo, whether the answers are fresh, the stage, and the HTTPS notice.
 * @param gates.demo - Whether the app runs as the browser demo.
 * @param gates.confirmed - Whether `/me` and `/version` came from the server during this page load.
 * @param gates.stage - The person's onboarding stage, or null.
 * @param gates.insecureNoticeOpen - Whether the HTTPS notice is open or still to be decided.
 * @returns True when it may open.
 */
export function mayOpenWhatsNew({
  demo,
  confirmed,
  stage,
  insecureNoticeOpen,
}: WhatsNewGates): boolean {
  return !demo && confirmed && stage !== "welcome" && !insecureNoticeOpen;
}

/** The storage key under which this device keeps the last release it saw. */
export const SEEN_RELEASE_KEY = "lantern.whats-new-seen";

/**
 * The last release this device saw.
 *
 * NOTE: storage can throw (private modes, blocked site data). That reads as a first visit, which shows nothing, so
 * such a browser never sees What's new by itself rather than seeing it on every load; More → What's new still lists it.
 *
 * @returns The version stored, or null for none or when storage can't be read.
 */
export function readSeenRelease(): string | null {
  try {
    return window.localStorage.getItem(SEEN_RELEASE_KEY);
  } catch {
    return null;
  }
}

/**
 * Records a release as seen on this device.
 *
 * Side effects: writes {@link SEEN_RELEASE_KEY} to localStorage where it can.
 *
 * @param version - The release.
 */
export function recordSeenRelease(version: string): void {
  try {
    window.localStorage.setItem(SEEN_RELEASE_KEY, version);
  } catch {
    // Storage refused the write (full, or blocked since it was read): this page keeps the sheet closed, and the next
    // load may show it again.
  }
}
