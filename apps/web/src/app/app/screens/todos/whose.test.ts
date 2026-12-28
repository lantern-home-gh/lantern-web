// whose.test.ts: whose to-dos the To-dos page shows: one member's across two lists, one for two people under each,
// unassigned ones only under Everyone, the starting choice on a phone and elsewhere, and the address round trip.

import { describe, expect, it } from "vitest";
import { EVERYONE, todosOf, whoseFrom, whoseParam } from "./whose";

const todo = (text: string, list: string, ...assigneeIds: string[]) => ({
  text,
  list,
  assigneeIds,
});

describe("todosOf", () => {
  const todos = [
    todo("Gate", "House", "sam"),
    todo("Gutters", "House"),
    todo("Parcel", "Errands", "sam"),
    todo("Bank", "Errands", "kit"),
  ];

  it("LST-8: keeps one member's to-dos from every list, in order", () => {
    expect(todosOf(todos, "sam").map((t) => `${t.text} (${t.list})`)).toEqual([
      "Gate (House)",
      "Parcel (Errands)",
    ]);
  });

  it("LST-8: puts a to-do for several people under each of them", () => {
    const party = [...todos, todo("Party", "House", "kit", "sam")];
    expect(todosOf(party, "sam").map((t) => t.text)).toEqual(["Gate", "Parcel", "Party"]);
    expect(todosOf(party, "kit").map((t) => t.text)).toEqual(["Bank", "Party"]);
  });

  it("LST-8: shows unassigned to-dos only under Everyone", () => {
    expect(todosOf(todos, null).map((t) => t.text)).toEqual(["Gate", "Gutters", "Parcel", "Bank"]);
    expect(todosOf(todos, "kit").map((t) => t.text)).toEqual(["Bank"]);
  });
});

describe("whoseFrom and whoseParam", () => {
  const members = new Set(["sam", "kit"]);

  it("LST-8: starts a phone on the signed-in member's own, and anything else on Everyone", () => {
    expect(whoseFrom(null, "sam", members)).toBe("sam");
    expect(whoseFrom(null, null, members)).toBeNull();
  });

  it("LST-8: keeps a choice in the address, one's own too, and Everyone as the plain address where it starts", () => {
    for (const start of ["sam", null]) {
      for (const whose of ["sam", "kit", null]) {
        expect(whoseFrom(whoseParam(whose, start), start, members)).toBe(whose);
      }
    }
    expect(whoseParam("sam", "sam")).toBe("sam");
    expect(whoseParam(null, "sam")).toBe(EVERYONE);
    expect(whoseParam(null, null)).toBeNull();
  });

  // A link to someone since deactivated, or a typo, shows everything rather than an empty page.
  it("LST-8: reads an id that is no member's as Everyone, but trusts it while the members load", () => {
    expect(whoseFrom("gone", null, members)).toBeNull();
    expect(whoseFrom("gone", null, undefined)).toBe("gone");
  });
});
