// reports.ts: the browser's and the phone app's usage and error reports: screens opened, named events, and uncaught
// errors, collected only while the household sends reports, and batched to the page's own server.

// TEL-2, TEL-3 (#1874, SPEC Section 6.21; docs/decisions/1874-client-reports.md). Screens are their route patterns,
// events are checked against their schemas before they're kept, and errors carry their scrubbed message and their
// frames without the page's origin. Everything goes to `POST /api/v1/reports` through `apiFetch`, so the phone app's
// requests carry its token and no page talks to another origin. The demo never collects anything.
"use client";

import {
  apiFetch,
  browserFamily,
  type ClientReport,
  nowInstant,
  osFamily,
  type ReportEvent,
  reportEventSchema,
  reportsResponseSchema,
  reportsSending,
  routePattern,
  type RoutePattern,
  scrubMessage,
  stackFrames,
  type HouseholdReports,
} from "@app/shared";
import { useEffect } from "react";
import { useDemoMode } from "./demo-mode";
import { lanternHost } from "./host";
import { useHousehold } from "./queries";
import { ReportBatcher } from "./report-batcher";

/** The most error reports one page load sends, so a loop that throws can't flood the server. */
const MAX_ERRORS = 10;

/** Where a report comes from. */
type ReportSurface = ClientReport["surface"];

/** The page's one batcher. */
const batcher = new ReportBatcher({
  send: (reports, keepalive) =>
    apiFetch(reportsResponseSchema, "/reports", {
      method: "POST",
      body: { reports },
      keepalive,
    }),
  isOnline: () => typeof navigator === "undefined" || navigator.onLine,
});

/** The surface reports name, set by the shell. */
let surface: ReportSurface = "app";

/** The screen last reported, so the same screen isn't reported again as its query changes. */
let lastScreen: RoutePattern | null = null;

/** Errors reported in this page load. */
let errorsSent = 0;

/**
 * The fields every client report carries: when, from which surface, and the browser's and system's families.
 *
 * @returns The fields.
 */
function common() {
  const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  return { at: nowInstant(), surface, browser: browserFamily(agent), os: osFamily(agent) };
}

/**
 * The screen on show, as its route pattern.
 *
 * @returns The pattern, or null outside the app and the display.
 */
export function currentRoute(): RoutePattern | null {
  return typeof window === "undefined" ? null : routePattern(window.location.pathname);
}

/**
 * Reports a screen opened, unless it's the one last reported.
 *
 * @param route - The screen's pattern.
 * Side effects: a report waiting to be sent, while collecting.
 */
export function reportScreen(route: RoutePattern | null): void {
  if (route === null || route === lastScreen || !batcher.collecting) return;
  lastScreen = route;
  batcher.add({ kind: "screen", route, ...common() });
}

/**
 * Reports a named event on the screen on show, dropped if its fields don't fit its schema.
 *
 * @param event - The event and its fields.
 * Side effects: a report waiting to be sent, while collecting.
 */
export function reportEvent(event: ReportEvent): void {
  if (!batcher.collecting) return;
  const parsed = reportEventSchema.safeParse(event);
  if (!parsed.success) return;
  batcher.add({ kind: "event", event: parsed.data, route: currentRoute(), ...common() });
}

/**
 * Whether reports are being collected now: the household sends them, outside the demo.
 *
 * @returns True while collecting.
 */
export function reportsCollecting(): boolean {
  return batcher.collecting;
}

/**
 * Reports an uncaught error: its name, its message scrubbed, and its frames, at most ten a page load.
 *
 * @param error - What was thrown, or a promise's rejection.
 * Side effects: a report waiting to be sent, while collecting.
 */
export function reportError(error: unknown): void {
  if (!batcher.collecting || errorsSent >= MAX_ERRORS) return;
  errorsSent += 1;
  const thrown = error instanceof Error ? error : null;
  const name = thrown?.name ?? "UnhandledRejection";
  batcher.add({
    kind: "error",
    name: /^[A-Za-z][A-Za-z0-9_.]{0,59}$/u.test(name) ? name : "Error",
    message: scrubMessage(thrown?.message ?? String(error)),
    frames: stackFrames(thrown?.stack),
    route: currentRoute(),
    ...common(),
  });
}

/**
 * A duration in whole milliseconds since an instant, for an event's `took`, within its schema's day.
 *
 * @param since - When it started.
 * @returns The milliseconds, at most a day.
 */
export function tookSince(since: ReturnType<typeof nowInstant>): number {
  const took = nowInstant().epochMilliseconds - since.epochMilliseconds;
  return Math.min(86_400_000, Math.max(0, Math.round(took)));
}

/**
 * Whether the page collects reports: never in the demo, and otherwise while the household sends them.
 *
 * @param demo - Whether this is the browser demo.
 * @param reports - `/household`'s `reports`.
 * @returns True while collecting.
 */
export function reportingActive(demo: boolean, reports: HouseholdReports | undefined): boolean {
  return !demo && reportsSending(reports);
}

/**
 * Collects the page's reports, for a shell to mount once: collecting only while the household sends them, a screen
 * whenever the route changes, uncaught errors and rejections, and a flush with `keepalive` as the page is hidden or
 * left, and when the browser comes back online.
 *
 * @param shell - The app's shell (the phone app's inside it) or a display's.
 * @param routeKey - Changes whenever the screen does: the shell's route.
 * Side effects: window listeners, removed on unmount; reports sent as {@link ReportBatcher} sends them.
 */
export function useReporting(shell: "app" | "display", routeKey: unknown): void {
  const demo = useDemoMode();
  const active = reportingActive(demo, useHousehold().data?.reports);

  useEffect(() => {
    surface = shell === "display" ? "display" : lanternHost() === null ? "app" : "phone";
  }, [shell]);

  useEffect(() => {
    batcher.setActive(active);
    if (!active) lastScreen = null;
  }, [active]);

  useEffect(() => {
    if (active) reportScreen(currentRoute());
  }, [active, routeKey]);

  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      // A script from another origin throws only "Script error." with no error: nothing of ours to report.
      if (event.error !== undefined && event.error !== null) reportError(event.error);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportError(event.reason);
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") void batcher.flush(true);
    };
    const onLeave = () => {
      void batcher.flush(true);
    };
    const onOnline = () => {
      void batcher.flush();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("online", onOnline);
    };
  }, []);
}
