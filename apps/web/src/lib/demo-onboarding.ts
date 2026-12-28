// demo-onboarding.ts: the browser demo's memory of the welcome, kept per browser, so Start over (a fresh household
// whose admin is at the welcome again) doesn't greet a returning visitor a second time.

import type { OnboardingStage } from "@app/shared";

/** What the demo remembers: the welcome has closed (`welcomed`), or the visitor ended it all (`done`). */
export type DemoOnboardingMemory = "welcomed" | "done";

/** The storage key; not keyed by the demo's user, whose id is new with every household. */
const KEY = "lantern.demo.onboarding";

// What this page wrote, for a browser whose storage can't be read or written (a private window, blocked storage): the
// memory then lasts as long as the page, as everything else in the demo does.
let fallback: DemoOnboardingMemory | null = null;

/**
 * The demo's memory of the welcome.
 *
 * @returns `welcomed`, `done`, or null for a first visit (or storage holding something else).
 */
export function readDemoOnboarding(): DemoOnboardingMemory | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "welcomed" || value === "done" ? value : null;
  } catch {
    return fallback;
  }
}

/**
 * Keeps the demo's memory of the welcome, or forgets it.
 *
 * Side effects: writes `lantern.demo.onboarding` in localStorage where it can.
 *
 * @param value - The memory, or null to forget it (More → Getting started).
 */
export function writeDemoOnboarding(value: DemoOnboardingMemory | null): void {
  fallback = value;
  try {
    if (value === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, value);
  } catch {
    // Kept for this page in `fallback`.
  }
}

/**
 * The stage the demo shows: the server's, except that a household at the welcome (every fresh one) is past it once
 * this browser has seen it, and finished once its visitor ended it.
 *
 * @param server - The stage the server, or this page's latest write, gives.
 * @param memory - The demo's memory.
 * @returns The stage to show.
 */
export function demoStage(
  server: OnboardingStage | null,
  memory: DemoOnboardingMemory | null,
): OnboardingStage | null {
  if (server !== "welcome") return server;
  if (memory === "welcomed") return "checklist";
  if (memory === "done") return "done";
  return "welcome";
}

/**
 * What the demo remembers after a write of a stage.
 *
 * @param stage - The stage written.
 * @returns The memory to keep, or null for the welcome, which More brings back by forgetting it.
 */
export function demoMemoryFor(stage: OnboardingStage): DemoOnboardingMemory | null {
  if (stage === "welcome") return null;
  return stage === "checklist" ? "welcomed" : "done";
}
