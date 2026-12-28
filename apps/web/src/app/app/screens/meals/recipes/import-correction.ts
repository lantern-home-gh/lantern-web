// import-correction.ts: what the recipe editor works out after the first save of an import from a link: what was saved
// as compared, the usage event, and whether to ask about sending the correction this week.

// FB-5 (docs/decisions/2025-import-corrections.md). The editor compares the draft it opened with against the one it
// saved, with the server's own `importCounts`, so it asks about the same corrections the server keeps. It asks at most
// once a week for each person on this device (localStorage `lantern.import-asked`).
"use client";

import {
  Temporal,
  importReportSite,
  nowInstant,
  type ImportCounts,
  type ImportedText,
  type ReportEvent,
} from "@app/shared";
import type { RecipeDraft } from "./editor";

/** Where the time each person was last asked is kept: member id to instant. */
const ASKED_KEY = "lantern.import-asked";

/** How long after being asked a person isn't asked again: a week, in hours, as an instant counts them. */
const ASK_EVERY = { hours: 7 * 24 } as const;

/**
 * A draft's title and lines as they're compared: the lines that aren't blank, headings included, as the server reads
 * them back.
 *
 * @param draft - The editor's draft.
 * @returns Its title (null when blank) and lines.
 */
export function draftText(draft: RecipeDraft): ImportedText {
  const lines = (text: string) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
  const title = draft.title.trim();
  return {
    title: title === "" ? null : title,
    ingredientLines: lines(draft.ingredients),
    steps: lines(draft.steps),
  };
}

/**
 * The usage event for a first save: its site, its outcome, and the counts, never their text (TEL-2).
 *
 * @param link - The import's link.
 * @param outcome - What the import did.
 * @param counts - How the save differed from what was read.
 * @returns The event.
 */
export function importCheckedEvent(
  link: string,
  outcome: "imported" | "no_recipe",
  counts: ImportCounts,
): ReportEvent {
  return {
    name: "recipe.import_checked",
    fields: { site: importReportSite(link), outcome, ...counts },
  };
}

/**
 * When each person was last asked, as this device kept it.
 *
 * @returns Member id to instant; none where storage is off or holds something else.
 */
function askedTimes(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ASKED_KEY) ?? "{}");
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Whether a person may be asked about a correction now: not asked on this device in the last week.
 *
 * @param memberId - The signed-in member.
 * @param now - Now; the real one by default.
 * @returns True when they may be asked.
 */
export function mayAsk(memberId: string, now: Temporal.Instant = nowInstant()): boolean {
  const last = askedTimes()[memberId];
  if (last === undefined) return true;
  try {
    return Temporal.Instant.compare(Temporal.Instant.from(last).add(ASK_EVERY), now) <= 0;
  } catch {
    return true;
  }
}

/**
 * Remembers that a person was asked, whatever they answered.
 *
 * Side effects: writes localStorage; without storage they may be asked again sooner, which is all.
 *
 * @param memberId - The signed-in member.
 * @param now - Now; the real one by default.
 */
export function noteAsked(memberId: string, now: Temporal.Instant = nowInstant()): void {
  try {
    localStorage.setItem(
      ASKED_KEY,
      JSON.stringify({ ...askedTimes(), [memberId]: now.toString() }),
    );
  } catch {
    // NOTE: storage can be off (a private window, a full quota).
  }
}
