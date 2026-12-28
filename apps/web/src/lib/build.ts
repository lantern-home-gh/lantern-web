// build.ts: telling a new build from this page's own. The server names its build in the stream's `hello`; a display
// that hears a different one reloads at its next idle moment, and the app offers a reload.

// Both builds are the commit baked in at build time (next.config.ts), "unknown" outside image builds.
"use client";

import { isReleaseVersion, nowInstant } from "@app/shared";
import { useEffect, useRef, useState } from "react";
import {
  clearSaverReload,
  reloadWait,
  sessionStore,
  writeSaverReload,
  type ReloadState,
} from "./reload-dark";

/** The build this page came from. */
export const PAGE_BUILD = process.env.APP_BUILD_SHA ?? "unknown";

/**
 * The version this page came from, baked in beside its build: `X.Y.Z` or `X.Y.Z-beta.N` for a release, `<branch>-<sha>`
 * for a branch's deploy (deploy.yml), and `dev` outside image builds.
 */
export const PAGE_VERSION = process.env.APP_VERSION ?? "dev";

// A branch's deploy names its version after the branch and the full commit (deploy.yml's APP_VERSION).
const BRANCH_BUILD = /^(?<branch>.+)-(?<sha>[0-9a-f]{40})$/;

/** What the sidebar's foot says is running: a release, a branch's build, or a build from a checkout. */
export type BuildStamp =
  | { readonly kind: "release"; readonly version: string; readonly commit: string | null }
  | { readonly kind: "branch"; readonly branch: string | null; readonly commit: string }
  | { readonly kind: "local" };

/**
 * Names the build a page runs, so people can tell which commit they're on (#1526).
 *
 * @param version - `APP_VERSION`, as {@link PAGE_VERSION}.
 * @param build - `APP_BUILD_SHA`, as {@link PAGE_BUILD}: the full commit, or "unknown" where the build doesn't bake it in
 *   (development, and the mobile app's bundle and the demo, which build without it).
 * @returns The release with its short commit when known; else the branch and short commit, the commit taken from a
 *   branch build's version when the page lacks it; else `local`.
 */
export function buildStamp(version: string = PAGE_VERSION, build: string = PAGE_BUILD): BuildStamp {
  const branchBuild = BRANCH_BUILD.exec(version)?.groups;
  const full = build !== "unknown" && build !== "" ? build : branchBuild?.sha;
  const commit = full?.slice(0, 7) ?? null;
  if (isReleaseVersion(version)) return { kind: "release", version, commit };
  if (commit === null) return { kind: "local" };
  return { kind: "branch", branch: branchBuild?.branch ?? null, commit };
}

/** Where a display remembers the build it last reloaded for, so a server that keeps naming it can't loop the reload. */
const RELOADED_KEY = "lantern.reloadedFor";

/**
 * Whether the server runs a build this page isn't.
 *
 * @param server - The build from the stream's `hello`.
 * @param page - This page's build.
 * @returns True when both are known and differ; an "unknown" side (a development build) never asks for a reload.
 */
export function isNewBuild(server: string, page: string = PAGE_BUILD): boolean {
  return server !== page && server !== "unknown" && page !== "unknown";
}

/** No touch, click, or key for this long counts as idle (DSP-9). */
export const IDLE_MS = 60_000;

/** What decides whether a display may reload now. */
export interface IdleState {
  /** When someone last touched, clicked, or typed, in epoch milliseconds. */
  readonly lastInputAt: number;
  readonly now: number;
  /** A dialog or sheet is open: someone may be halfway through something. */
  readonly dialogOpen: boolean;
  /** A PIN unlock is in force (DSP-4): someone is using the display. */
  readonly elevated: boolean;
  /** The night overlay covers the screen (DSP-7): nobody is looking, so a reload disturbs no one. */
  readonly asleep: boolean;
}

/**
 * Whether a display may reload for a new build now (DSP-9).
 *
 * @param state - The display's state.
 * @returns True asleep, or awake with no dialog, no unlock, and no input for {@link IDLE_MS}.
 */
export function idleEnough(state: IdleState): boolean {
  if (state.asleep) return true;
  if (state.dialogOpen || state.elevated) return false;
  return state.now - state.lastInputAt >= IDLE_MS;
}

/**
 * Reloads a display for a new build at its next idle moment (DSP-9): checks every 5 seconds once one is pending. While
 * the screensaver shows it fades to black first and marks the reload, so the page that loads starts dark and brings
 * the screensaver straight back (#1645); a touch during that fade calls the reload off until the next idle moment.
 *
 * Side effects: input listeners on the window while mounted; `location.reload()` when idle, at most once per build per
 * tab (sessionStorage remembers it), and the screensaver's mark in sessionStorage before a reload during it.
 *
 * @param pending - The server's build, once it differs from this page's; null until then.
 * @param state - Whether a PIN unlock is in force, whether the night overlay is up, and whether the screensaver shows.
 * @param state.elevated - See {@link IdleState}.
 * @param state.asleep - See {@link IdleState}.
 * @param state.saverShowing - See {@link ReloadState}.
 * @returns Whether the screensaver is fading to black for the reload.
 */
export function useReloadWhenIdle(
  pending: string | null,
  state: { readonly elevated: boolean } & ReloadState,
): boolean {
  const lastInputAt = useRef(0);
  const latest = useRef(state);
  const [darkening, setDarkening] = useState(false);
  // Counts reloads called off by a touch, so the idle check starts again.
  const [calledOff, setCalledOff] = useState(0);
  useEffect(() => {
    latest.current = state;
  });
  useEffect(() => {
    lastInputAt.current = nowInstant().epochMilliseconds;
    const touched = () => {
      lastInputAt.current = nowInstant().epochMilliseconds;
    };
    const events = ["pointerdown", "keydown", "wheel"] as const;
    for (const name of events) window.addEventListener(name, touched, { passive: true });
    return () => {
      for (const name of events) window.removeEventListener(name, touched);
    };
  }, []);
  useEffect(() => {
    if (pending === null || readReloaded() === pending) return undefined;
    let fade: ReturnType<typeof setTimeout> | undefined;
    const events = ["pointerdown", "keydown"] as const;
    // A touch during the fade: someone is there, so the screensaver ends as usual and the reload waits for the next
    // idle moment, without its mark, which would start that page dark.
    const callOff = () => {
      clearTimeout(fade);
      for (const name of events) window.removeEventListener(name, callOff, { capture: true });
      clearSaverReload(sessionStore());
      setDarkening(false);
      setCalledOff((count) => count + 1);
    };
    const reload = () => {
      for (const name of events) window.removeEventListener(name, callOff, { capture: true });
      writeReloaded(pending);
      window.location.reload();
    };
    const timer = setInterval(() => {
      const ready = idleEnough({
        lastInputAt: lastInputAt.current,
        now: nowInstant().epochMilliseconds,
        dialogOpen: document.querySelector('[role="dialog"], [role="alertdialog"]') !== null,
        ...latest.current,
      });
      if (!ready) return;
      clearInterval(timer);
      const wait = reloadWait(latest.current);
      if (wait === 0) {
        reload();
        return;
      }
      writeSaverReload(sessionStore(), nowInstant().epochMilliseconds);
      setDarkening(true);
      for (const name of events) window.addEventListener(name, callOff, { capture: true });
      fade = setTimeout(reload, wait);
    }, 5000);
    return () => {
      clearInterval(timer);
      clearTimeout(fade);
      for (const name of events) window.removeEventListener(name, callOff, { capture: true });
    };
  }, [pending, calledOff]);
  return darkening;
}

/**
 * The server's build once it differs from this page's, from the stream's `hello`.
 *
 * @returns The pending build (null until one arrives) and the callback for `useChangeStream`'s `onBuild`.
 */
export function useNewBuild(): readonly [string | null, (build: string) => void] {
  const [pending, setPending] = useState<string | null>(null);
  const onBuild = (build: string) => {
    setPending(isNewBuild(build) ? build : null);
  };
  return [pending, onBuild] as const;
}

/**
 * The build this tab last reloaded for.
 *
 * @returns It, or null (also when storage is unavailable).
 */
function readReloaded(): string | null {
  try {
    return window.sessionStorage.getItem(RELOADED_KEY);
  } catch {
    return null;
  }
}

/**
 * Remembers the build this tab is reloading for.
 *
 * @param build - The build.
 */
function writeReloaded(build: string): void {
  try {
    window.sessionStorage.setItem(RELOADED_KEY, build);
  } catch {
    // Private mode or blocked storage: the loop guard is lost, and the reload still happens.
  }
}
