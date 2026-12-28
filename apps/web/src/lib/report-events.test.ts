// report-events.test.ts: every event the screens send stays inside its schema, the worked-out ones included, and the
// page collects nothing in the demo or while the household sends nothing.

import { REPORT_EVENTS, type ReportEvent, reportEventSchema } from "@app/shared";
import { describe, expect, it } from "vitest";
import { budgetEntryEvent, homeEvent, linkImportEvent, listItemEvent } from "./report-events";
import { importCheckedEvent } from "../app/app/screens/meals/recipes/import-correction";
import { reportingActive } from "./reports";

/** Each event as its call site sends it. */
const SENT: ReportEvent[] = [
  { name: "chore.completed", fields: { from: "home", approval: true } },
  { name: "routine.finished", fields: { steps: 4, took: 90_000 } },
  { name: "habit.logged", fields: { period: "week" } },
  listItemEvent("voice", "grocery"),
  listItemEvent("quick-add", "todo"),
  listItemEvent("suggestion", "generic"),
  listItemEvent("meals", "grocery"),
  { name: "calendar.event_added", fields: { allDay: false, repeats: true } },
  { name: "meal.planned", fields: { kind: "recipe", leftovers: 2 } },
  linkImportEvent("https://www.tiktok.com/@cook/video/1"),
  linkImportEvent("https://recipes.example.test/tacos"),
  { name: "recipe.imported", fields: { source: "ai-caption" } },
  importCheckedEvent("https://www.instagram.com/reel/abc/", "imported", {
    titleChanged: true,
    ingredientsAdded: 0,
    ingredientsRemoved: 1,
    stepsAdded: 0,
    stepsRemoved: 1,
    movedToSteps: 0,
    movedToIngredients: 0,
  }),
  { name: "recipe.cooked", fields: { steps: 6, took: 1_200_000 } },
  budgetEntryEvent("quick-add", { categoryId: "c" } as never),
  budgetEntryEvent("editor", { parts: [{ split: { mode: "equal" } }, {}] }),
  budgetEntryEvent("receipt", { split: { mode: "equal" } }),
  { name: "budget.statement_imported", fields: { added: 40, skipped: 2 } },
  { name: "ai.import_started", fields: { kind: "pdf" } },
  homeEvent("this-device", [{ visible: true }, { visible: false }, { visible: true }]),
  { name: "display.paired", fields: {} },
  { name: "app.pulled_to_refresh", fields: {} },
];

describe("the screens' events", () => {
  it("TEL-2: every event sent fits its schema, and every event in the list has a call site", () => {
    for (const event of SENT) expect(reportEventSchema.safeParse(event).success).toBe(true);
    expect(new Set(SENT.map((event) => event.name))).toEqual(new Set(REPORT_EVENTS));
  });

  it("TEL-2: works out a list's kind, a bill's parts and split, a caption, and the cards shown", () => {
    expect(listItemEvent("quick-add", "generic").fields).toEqual({
      via: "quick-add",
      list: "other",
    });
    expect(
      budgetEntryEvent("editor", { parts: [{}, { split: { mode: "equal" } }] }).fields,
    ).toEqual({
      via: "editor",
      parts: 2,
      split: true,
    });
    expect(budgetEntryEvent("quick-add", {}).fields).toEqual({
      via: "quick-add",
      parts: 1,
      split: false,
    });
    for (const post of [
      "https://www.tiktok.com/@a/video/1",
      "https://www.instagram.com/reel/DLanternRe1/",
      "https://www.facebook.com/reel/1/",
      "https://www.youtube.com/shorts/LanternTst1",
    ]) {
      expect(linkImportEvent(post).fields).toEqual({ source: "caption" });
    }
    expect(linkImportEvent("https://notfacebook.com/reel/1/").fields).toEqual({ source: "link" });
    expect(linkImportEvent("not a link").fields).toEqual({ source: "link" });
    expect(homeEvent("all", [{ visible: true }, { visible: false }]).fields).toEqual({
      devices: "all",
      cards: 1,
    });
  });

  it("TEL-1, TEL-3: collects only while the household sends, and never in the demo", () => {
    const sending = { available: true, alwaysOn: false, on: true, answered: true };
    expect(reportingActive(false, sending)).toBe(true);
    expect(reportingActive(true, sending)).toBe(false);
    expect(reportingActive(false, { ...sending, answered: false })).toBe(false);
    expect(reportingActive(false, { ...sending, available: false })).toBe(false);
    expect(reportingActive(false, undefined)).toBe(false);
  });
});
