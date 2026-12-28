// delete-choice.test.ts: a calendar's editor offers deleting it as the server allows: only the last local calendar is
// kept, and a linked household's calendar isn't deleted here.

import type { Calendar } from "@app/shared";
import { describe, expect, it } from "vitest";
import { deleteChoice } from "./delete-choice";

/**
 * Calendars of the kinds given, as the editor's list has them.
 *
 * @param kinds - Each calendar's kind.
 * @returns The calendars.
 */
const of = (...kinds: Calendar["kind"][]) => kinds.map((kind) => ({ kind }));

describe("deleteChoice", () => {
  // The bug: the last-calendar rule counted the calendar's own kind, so a sole holiday, invited, or linked calendar
  // read as the last one and its Delete button stayed disabled.
  it("lets a sole holiday or invited calendar go while a local one remains", () => {
    const calendars = of("local", "holiday", "invited", "birthdays");
    expect(deleteChoice("holiday", calendars)).toBe("holiday");
    expect(deleteChoice("invited", calendars)).toBe("delete");
  });

  it("keeps the last local calendar, and lets one of several go", () => {
    expect(deleteChoice("local", of("local", "holiday", "feed"))).toBe("last");
    expect(deleteChoice("local", of("local", "local"))).toBe("delete");
  });

  it("unsubscribes from a feed, leaves a linked calendar to its household, and offers nothing for overlays", () => {
    expect(deleteChoice("feed", of("local", "feed"))).toBe("unsubscribe");
    expect(deleteChoice("linked", of("local", "linked"))).toBe("linked");
    for (const kind of ["birthdays", "meals", "todos"] as const) {
      expect(deleteChoice(kind, of("local", kind))).toBe("none");
    }
  });
});
