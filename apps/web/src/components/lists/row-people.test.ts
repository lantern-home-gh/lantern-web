// row-people.test.ts: who a list item can be for (active members but the contributor), and who its row shows: members
// only, in the household's order, and three avatars at most, past which two show and the rest fold into the "+N".

import type { Member } from "@app/shared";
import { describe, expect, it } from "vitest";
import { assignable, rowAvatars, rowPeople } from "./row-people";

const member = (id: string, name: string, sortOrder: number): Member => ({
  id,
  name,
  color: "teal",
  avatarEmoji: null,
  role: "adult",
  birthday: null,
  sortOrder,
  active: true,
  email: null,
  hasPin: false,
});

// The household's order, which isn't the order of the ids an item carries (sorted by id).
const HOUSEHOLD = [
  member("m-4", "Alex", 0),
  member("m-2", "Sam", 1),
  member("m-3", "Maya", 2),
  member("m-1", "Leo", 3),
];

const names = (people: readonly { readonly name: string }[]) => people.map((person) => person.name);

describe("assignable", () => {
  // Grandma Rose, the demo's contributor, was once offered as a to-do's person and as who did it (#1405).
  it("LST-8: offers active members in the household's order, leaving out the contributor", () => {
    const household = [
      ...HOUSEHOLD,
      { ...member("m-5", "Rose", 4), role: "contributor" as const },
      { ...member("m-6", "Pat", 5), active: false },
    ];
    expect(names(assignable(household))).toEqual(["Alex", "Sam", "Maya", "Leo"]);
  });
});

describe("rowPeople", () => {
  it("LST-8: keeps the household's order and leaves out ids that aren't members", () => {
    expect(names(rowPeople(["m-1", "m-2", "m-gone", "m-4"], HOUSEHOLD))).toEqual([
      "Alex",
      "Sam",
      "Leo",
    ]);
  });

  it("LST-8: shows no one while the members load", () => {
    expect(rowPeople(["m-1"], undefined)).toEqual([]);
  });

  it("LST-2: carries what the avatar needs", () => {
    expect(rowPeople(["m-2"], HOUSEHOLD)).toEqual([
      { id: "m-2", name: "Sam", color: "teal", emoji: null, photoUrl: null, buddy: null },
    ]);
  });
});

describe("rowAvatars", () => {
  const people = (count: number) =>
    rowPeople(["m-1", "m-2", "m-3", "m-4"], HOUSEHOLD.slice(0, count));

  it("LST-8: shows everyone up to three", () => {
    expect(rowAvatars([])).toEqual({ shown: [], rest: [] });
    const three = rowAvatars(people(3));
    expect(names(three.shown)).toEqual(["Alex", "Sam", "Maya"]);
    expect(three.rest).toEqual([]);
  });

  // With four, three avatars and a "+1" would take four places; two and a "+2" keep the row's three.
  it("LST-8: past three, shows two and folds the rest into the count", () => {
    const four = rowAvatars(people(4));
    expect(names(four.shown)).toEqual(["Alex", "Sam"]);
    expect(names(four.rest)).toEqual(["Maya", "Leo"]);
  });
});
