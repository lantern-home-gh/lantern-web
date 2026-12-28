// whats-new.tsx: What's new's controller in the app: the sheet that opens once on a device after an upgrade, and the
// releases' words, which More → What's new reads too.

// Which entries show, and when, are the pure rules in lib/whats-new.ts; this reads what they need and records.
"use client";

import { nowInstant, type MeResponse } from "@app/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";
import { WhatsNewSheet, type WhatsNewRelease } from "@/components/whats-new-sheet";
import { useDemoMode } from "@/lib/demo-mode";
import { shouldShowInsecureContextNotice, subscribeInsecureContext } from "@/lib/insecure-context";
import { fetchedSince, useOnboardingStage } from "@/lib/onboarding";
import { useVersion } from "@/lib/queries";
import {
  mayOpenWhatsNew,
  planWhatsNew,
  readSeenRelease,
  recordSeenRelease,
  speakingRelease,
  WHATS_NEW,
  type WhatsNewEntry,
} from "@/lib/whats-new";

/** This bundle's own release, baked in at build time (next.config.ts), whose words it carries; `dev` for a branch. */
const BUNDLE_RELEASE = process.env.APP_VERSION ?? "dev";

/**
 * The HTTPS notice's state while the page hydrates, before the address bar can be read: open, so What's new never
 * opens under a notice that's about to.
 *
 * @returns True.
 */
function noticeMayOpen(): boolean {
  return true;
}

/**
 * Words releases' entries for the sheet and More → What's new.
 *
 * @param entries - The entries, in the order they show.
 * @returns Each release's version, heading, and items in words.
 */
export function useWhatsNewReleases(entries: readonly WhatsNewEntry[]): WhatsNewRelease[] {
  const t = useTranslations("app.whatsNew");
  const words = useTranslations("app.whatsNew.versions");
  return entries.map((entry) => ({
    version: entry.version,
    heading: t("version", { version: entry.version }),
    items: entry.items.map((item) => words(item)),
  }));
}

/**
 * What's new (OPS-8), mounted in the app's frame alone, so never on a display. Once per device, after the server's
 * release (`GET /version`) is newer than the last one this device saw, it opens with that release's entry and those of
 * any skipped since (`planWhatsNew`), when `mayOpenWhatsNew` allows: never in the browser demo, only once `/me` and the
 * release came from the server during this page load, and not while the welcome or the HTTPS notice is open or due.
 * A device's first visit records the release and shows nothing, as does an upgrade with no entry, except that someone
 * whose first run is done sees that release's own entry there (`planWhatsNew`'s `returning`). The release is never
 * later than this bundle's own (`speakingRelease`), whose words these are.
 *
 * The last release seen is read once, as the page loads, so the sheet keeps its entries while it animates closed.
 *
 * Side effects: reads `/version`; records the release in localStorage (`recordSeenRelease`), at once when there's
 * nothing to show, or once the sheet closes.
 *
 * @param props - The signed-in person, and whether `/me` is fresh.
 * @param props.me - The signed-in person, whose onboarding stage it waits for.
 * @param props.meConfirmed - Whether `me` came from the server during this page load (see `AppFrame`).
 * @returns The sheet, closed unless every gate holds; nothing in the demo.
 */
export function WhatsNew({
  me,
  meConfirmed,
}: {
  readonly me: MeResponse;
  readonly meConfirmed: boolean;
}) {
  const t = useTranslations("app.whatsNew");
  const demo = useDemoMode();
  const stage = useOnboardingStage(me);
  const insecureNoticeOpen = useSyncExternalStore(
    subscribeInsecureContext,
    shouldShowInsecureContextNotice,
    noticeMayOpen,
  );
  // As for `/me` (SignedInApp): a release restored from the offline cache doesn't count, only one read this page load.
  // This mounts before `/version` is first asked for, so its observer sees that fetch.
  const [mountedAt] = useState(() => nowInstant().epochMilliseconds);
  const version = useVersion(!demo);
  const server = fetchedSince(version, mountedAt) ? (version.data?.version ?? null) : null;
  const running = server === null ? null : speakingRelease(server, BUNDLE_RELEASE);
  const [lastSeen] = useState(readSeenRelease);
  const [closed, setClosed] = useState(false);
  const plan =
    running === null ? null : planWhatsNew(lastSeen, running, WHATS_NEW, stage === "done");
  const recordNow = plan !== null && plan.entries.length === 0 ? plan.record : null;
  const releases = useWhatsNewReleases(plan?.entries ?? []);

  useEffect(() => {
    // A first visit, or an upgrade with nothing to tell, is recorded without waiting for anything.
    if (!demo && recordNow !== null) recordSeenRelease(recordNow);
  }, [demo, recordNow]);

  if (demo || plan === null || plan.entries.length === 0) return null;
  const open =
    !closed && mayOpenWhatsNew({ demo, confirmed: meConfirmed, stage, insecureNoticeOpen });
  return (
    <WhatsNewSheet
      open={open}
      title={t("title")}
      description={t("description")}
      releases={releases}
      closeLabel={t("close")}
      onClose={() => {
        setClosed(true);
        if (plan.record !== null) recordSeenRelease(plan.record);
      }}
    />
  );
}
