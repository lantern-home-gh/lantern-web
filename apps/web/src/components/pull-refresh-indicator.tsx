// pull-refresh-indicator.tsx: pull down to refresh's indicator: a round badge in the band the content opens as the
// finger pulls it down, turning with the pull, spinning while the refresh runs, and a polite announcement once it's done.
"use client";

import { RefreshCwIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PullRefreshIndicatorProps {
  /** The pull's travel in CSS pixels, from `usePullToRefresh`: how far the badge has turned and faded in. */
  readonly distance: number;
  /**
   * The band the content has opened above itself, in CSS pixels (`contentOffset`): the indicator's height, the badge
   * centred in it and clipped to it, so it never draws over the content.
   */
  readonly band: number;
  /** Following the finger: drawn where the finger has it, with no transition. */
  readonly pulling: boolean;
  /** The refresh is under way: the arrow spins. */
  readonly refreshing: boolean;
  /** How far it must travel to refresh, for its fade in and its turn. */
  readonly threshold: number;
  /** Words under the badge, such as Release to refresh or Offline; none while there's nothing to say. */
  readonly label?: string;
  /** What the polite live region says, such as Refreshed; empty while there's nothing to announce. */
  readonly announcement: string;
  /** Reduced motion: it appears and goes, with no spring and no spin. */
  readonly reducedMotion: boolean;
  /** How long it takes to spring back, in ms. */
  readonly springMs: number;
  /** Where its top sits; the gallery draws it in place, the shell under its top bar, over the band. */
  readonly className?: string;
}

/**
 * The indicator. Hidden from screen readers, since the pull isn't the only way to refresh (reloading the page is the
 * equivalent); the live region beside it says Refreshed once a refresh is done.
 *
 * @param props - The pull and what to say.
 * @param props.distance - The travel.
 * @param props.band - The band's height.
 * @param props.pulling - Whether it follows the finger.
 * @param props.refreshing - Whether it spins.
 * @param props.threshold - The travel a release needs.
 * @param props.label - Words under the badge.
 * @param props.announcement - What the live region says.
 * @param props.reducedMotion - Whether reduced motion is asked for.
 * @param props.springMs - The spring back's length.
 * @param props.className - Its placement.
 * @returns The indicator and the live region.
 */
export function PullRefreshIndicator({
  distance,
  band,
  pulling,
  refreshing,
  threshold,
  label,
  announcement,
  reducedMotion,
  springMs,
  className,
}: PullRefreshIndicatorProps) {
  const progress = Math.min(1, distance / threshold);
  const spring =
    pulling || reducedMotion
      ? "none"
      : `height ${String(springMs)}ms ease-out, opacity ${String(springMs)}ms ease-out`;
  return (
    <>
      {/* As tall as the band the content opened, the badge centred in it and clipped to it, so it sits in the band and
          never over the content below (#1786). */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none flex items-center justify-center overflow-hidden",
          className,
        )}
        style={{ height: `${String(Math.max(0, band))}px`, transition: spring }}
      >
        <div
          className="flex shrink-0 flex-col items-center gap-2"
          style={{ opacity: refreshing ? 1 : progress, transition: spring }}
        >
          <span className="flex size-10 items-center justify-center rounded-full border border-border bg-card text-primary shadow-md">
            <RefreshCwIcon
              className={cn("size-5", refreshing && !reducedMotion && "animate-spin")}
              style={refreshing ? undefined : { transform: `rotate(${String(progress * 270)}deg)` }}
            />
          </span>
          {label !== undefined && label !== "" && (
            <span className="rounded-full bg-card px-3 py-1 text-xs font-semibold text-text shadow-sm">
              {label}
            </span>
          )}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}
