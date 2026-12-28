// sources.test.ts: which occurrences the calendar treats as Lantern's own, imported, or virtual, and which calendars
// hold imported events.

import { describe, expect, it } from "vitest";
import { holdsImportedEvents, originOf } from "./sources";

describe("originOf", () => {
  // An invite or a linked household's event offered Edit and Delete, which the server refuses (#1345).
  it("treats every stored source but Lantern's own as imported", () => {
    expect(originOf("local")).toBe("local");
    expect(originOf("feed")).toBe("imported");
    expect(originOf("email")).toBe("imported");
    expect(originOf("linked")).toBe("imported");
    expect(originOf("ai")).toBe("imported");
  });

  it("treats birthdays, holidays, meals, and to-dos as virtual", () => {
    for (const source of ["birthday", "holiday", "meal", "todo"] as const) {
      expect(originOf(source)).toBe("virtual");
    }
  });
});

describe("holdsImportedEvents", () => {
  it("is true for subscribed, invited, and linked calendars only", () => {
    expect(holdsImportedEvents("feed")).toBe(true);
    expect(holdsImportedEvents("invited")).toBe(true);
    expect(holdsImportedEvents("linked")).toBe(true);
    for (const kind of ["local", "holiday", "birthdays", "meals", "todos"] as const) {
      expect(holdsImportedEvents(kind)).toBe(false);
    }
  });
});
