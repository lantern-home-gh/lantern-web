// pull-refresh.tsx: pull down to refresh in the app on a phone: the gesture, the screen moving down to open a band for
// the indicator, and what a release does (refetch, reload for a new build, or say it's offline).
"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState, type RefObject } from "react";
import { PullRefreshIndicator } from "@/components/pull-refresh-indicator";
import { useIsMobile } from "@/hooks/use-mobile";
import { requestRefresh } from "@/lib/change-stream";
import { useOffline } from "@/lib/connectivity";
import {
  bandHeight,
  contentOffset,
  isArmed,
  MIN_SPIN_MS,
  OFFLINE_HOLD_MS,
  PULL_THRESHOLD_PX,
  offsetSpringMs,
  refreshChoice,
  SPRING_MS,
} from "@/lib/pull-refresh";
import { usePullToRefresh } from "@/lib/use-pull-refresh";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { reportEvent } from "@/lib/reports";

/**
 * The classes that move a screen's content down by the pull, for the shell's screen wrapper: `translate` from the
 * frame's `--pull-translate`, springing over `--pull-ms`, both set by {@link PullToRefresh} (#1786).
 *
 * NOTE: the `translate` property, not `transform`, so it composes with the screen's own fade in (`screen-enter`, which
 * animates `transform`); a translate moves the content without changing layout, so the frame's scroll, the sticky
 * headers, the bottom bar's room, and a calendar fitted to the frame's height stay as they are, where a margin would
 * shrink the wrapper and squeeze them on every move. And `none` at rest, never `0 0`: any other value makes the wrapper
 * the containing block of the screens' `fixed` elements (the floating add buttons, Lists' suggestion strip), so they'd
 * be placed by the wrapper; only while the content is off its place do they move with it.
 */
export const PULL_SHIFT_CLASS =
  "[translate:var(--pull-translate,none)] [transition:translate_var(--pull-ms,0ms)_ease-out]";

/** How long Refreshed stays in the live region, long enough for a screen reader to read it. */
const ANNOUNCE_MS = 3_000;

/**
 * Waits.
 *
 * @param ms - How long.
 * @returns Resolves after it.
 */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Pull down to refresh (APP-2), below md in the app; the display never has it (DSP-5). A release past the threshold
 * refetches every active query at once through `requestRefresh`, spinning at least `MIN_SPIN_MS`, so the screen keeps
 * its place, its scroll, and anything half typed (docs/decisions/1747-pull-refetches.md); with a new build on the
 * server it reloads the page instead, and offline it shows the offline notice's words and refetches nothing.
 *
 * Side effects: through `usePullToRefresh`, touch listeners on the frame; `--pull-translate` and `--pull-ms` set on the
 * frame, which move the screen's content (`PULL_SHIFT_CLASS`); the refetches, or `location.reload()`.
 *
 * @param props - The frame and the server's build.
 * @param props.frameRef - The screen's frame, which scrolls.
 * @param props.newBuild - The server's build once it differs from the page's (`useNewBuild`), else null.
 * @returns The indicator and its live region.
 */
export function PullToRefresh({
  frameRef,
  newBuild,
}: {
  readonly frameRef: RefObject<HTMLElement | null>;
  readonly newBuild: string | null;
}) {
  const t = useTranslations("app.pullRefresh");
  const header = useTranslations("app.header");
  const client = useQueryClient();
  const phone = useIsMobile();
  const offline = useOffline();
  const reducedMotion = useReducedMotion();
  const [said, setSaid] = useState<"refreshed" | "offline" | null>(null);
  useEffect(() => {
    if (said === null) return undefined;
    const timer = setTimeout(() => {
      setSaid(null);
    }, ANNOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [said]);
  const pull = usePullToRefresh(frameRef, {
    enabled: phone,
    onRefresh: async () => {
      reportEvent({ name: "app.pulled_to_refresh", fields: {} });
      const choice = refreshChoice({ offline, newBuild });
      if (choice === "reload") {
        window.location.reload();
        return new Promise<void>(() => {
          // Never settles: the indicator spins until the page goes.
        });
      }
      if (choice === "offline") {
        setSaid("offline");
        await wait(OFFLINE_HOLD_MS);
        return;
      }
      setSaid(null);
      // A failed refetch keeps what the screen had, as any refetch does; the indicator still goes.
      await Promise.allSettled([requestRefresh(client), wait(MIN_SPIN_MS)]);
      setSaid("refreshed");
    },
  });
  const refreshing = pull.phase === "refreshing";
  const label =
    refreshing && said === "offline"
      ? header("offline")
      : pull.phase === "pulling" && isArmed(pull.distance)
        ? t("release")
        : undefined;
  // The screen's content moves down by the pull, opening the band the indicator sits in, as iOS's own pull does
  // (#1786): set on the frame, which the screen wrapper reads (PULL_SHIFT_CLASS), so the shell doesn't render again on
  // every move of the finger.
  const labelled = refreshing && label !== undefined;
  // iOS's rubber band moves the content itself while a drag rides it, so only the band opens then (#1789).
  const offset = phone ? contentOffset(pull.phase, pull.distance, labelled, pull.rubberBand) : 0;
  const band = bandHeight(pull.phase, pull.distance, labelled);
  const springMs = offsetSpringMs(pull.phase, reducedMotion);
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    frame.style.setProperty("--pull-translate", offset > 0 ? `0 ${String(offset)}px` : "none");
    frame.style.setProperty("--pull-ms", `${String(springMs)}ms`);
  }, [frameRef, offset, springMs]);
  if (!phone) return null;
  return (
    <PullRefreshIndicator
      distance={pull.distance}
      band={band}
      pulling={pull.phase === "pulling"}
      refreshing={refreshing}
      threshold={PULL_THRESHOLD_PX}
      label={label}
      announcement={
        said === "refreshed" ? t("refreshed") : said === "offline" ? header("offline") : ""
      }
      reducedMotion={reducedMotion}
      springMs={SPRING_MS}
      // Under the top bar (h-12, grown by the top safe area in the phone app), over the band the content opened, below
      // the screen's modals.
      className="fixed inset-x-0 top-[calc(3rem+env(safe-area-inset-top))] z-30"
    />
  );
}
