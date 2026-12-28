// todos-choice.test.ts: the Today panel's to-dos: overdue and due today only, from to-do lists only, for the members
// on screen (any of a to-do's people) with unassigned ones always, unchecked only; Home's undated ones, and every one.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import type { ListItemView, ListView } from "@/lib/offline-lists";
import { allTodos, homeTodos, todaysTodos } from "./todos-choice";

// Friday 24 October 2031, 10:00 on the household's wall clock.
const NOW = Temporal.PlainDateTime.from("2031-10-24T10:00");

let n = 0;
const nextId = () => {
  n += 1;
  return `item-${String(n)}`;
};
const item = (
  text: string,
  dueDate: string | null,
  extra: Partial<Pick<ListItemView, "dueTime" | "assigneeIds" | "checked">> = {},
): ListItemView => ({
  id: nextId(),
  listId: "list",
  text,
  quantity: null,
  unit: null,
  category: null,
  assigneeIds: extra.assigneeIds ?? [],
  checked: extra.checked ?? false,
  checkedAt: null,
  sortOrder: n,
  recipeIds: [],
  dueDate: dueDate === null ? null : Temporal.PlainDate.from(dueDate),
  dueTime: extra.dueTime ?? null,
  note: null,
});

const list = (name: string, type: ListView["type"], items: ListItemView[]): ListView => ({
  id: name,
  name,
  color: "teal",
  icon: "✅",
  type,
  isDefaultGrocery: type === "grocery",
  sortOrder: 0,
  uncheckedCount: items.filter((one) => !one.checked).length,
  items,
});

const LISTS = [
  list("House", "todo", [
    item("Plumber", "2031-10-23", { assigneeIds: ["sam"] }),
    item("Library", "2031-10-24", { dueTime: "17:00", assigneeIds: ["kit"] }),
    item("Bins", "2031-10-24", { dueTime: "08:00" }),
    item("Gutters", null),
    item("Lawn", "2031-10-25"),
    item("Fish", "2031-10-24", { checked: true }),
  ]),
  list("Errands", "todo", [item("Parcel", "2031-10-24", { assigneeIds: ["sam"] })]),
  list("Grocery", "grocery", [item("Milk", "2031-10-24")]),
];

const picked = (shown: readonly string[] | null) =>
  todaysTodos(LISTS, NOW, shown).map((section) => [
    section.kind,
    section.items.map((todo) => `${todo.text} (${todo.list.name})`),
  ]);

describe("todaysTodos", () => {
  it("LST-8: picks the overdue to-dos, today's past times among them, then today's, from to-do lists only", () => {
    expect(picked(null)).toEqual([
      ["overdue", ["Plumber (House)", "Bins (House)"]],
      // A day's untimed to-dos come before its timed ones, as on the To-dos page.
      ["today", ["Parcel (Errands)", "Library (House)"]],
    ]);
  });

  it("LST-8: keeps the on-screen members' to-dos and everyone's unassigned ones", () => {
    expect(picked(["sam"])).toEqual([
      ["overdue", ["Plumber (House)", "Bins (House)"]],
      ["today", ["Parcel (Errands)"]],
    ]);
    expect(picked([])).toEqual([["overdue", ["Bins (House)"]]]);
  });

  it("LST-8: shows a to-do for several people while any of them is on screen", () => {
    const party = [
      list("House", "todo", [item("Party", "2031-10-24", { assigneeIds: ["kit", "sam"] })]),
    ];
    for (const shown of [["sam"], ["kit"], ["kit", "sam"]]) {
      expect(
        todaysTodos(party, NOW, shown).flatMap((section) => section.items),
        shown.join(),
      ).toHaveLength(1);
    }
    expect(todaysTodos(party, NOW, ["ada"])).toEqual([]);
  });

  it("LST-8: shows nothing when nothing is due", () => {
    expect(todaysTodos([list("House", "todo", [item("Gutters", null)])], NOW, null)).toEqual([]);
  });
});

describe("homeTodos", () => {
  const names = (result: ReturnType<typeof homeTodos>) => [
    result.undated,
    result.sections.flatMap((section) => section.items.map((todo) => todo.text)),
  ];

  it("DASH-1: lists what is due, as the Today panel does, while anything is", () => {
    expect(names(homeTodos(LISTS, NOW, null))).toEqual([
      false,
      ["Plumber", "Bins", "Parcel", "Library"],
    ]);
  });

  it("DASH-1: lists the undated to-dos when nothing is overdue or due today, never later ones (#616)", () => {
    const quiet = [
      list("House", "todo", [
        item("Gutters", null),
        item("Lawn", "2031-10-25"),
        item("Garage", null, { assigneeIds: ["kit"] }),
        item("Shed", null, { checked: true }),
      ]),
      list("Grocery", "grocery", [item("Milk", null)]),
    ];
    expect(names(homeTodos(quiet, NOW, null))).toEqual([true, ["Gutters", "Garage"]]);
    expect(names(homeTodos(quiet, NOW, ["sam"]))).toEqual([true, ["Gutters"]]);
  });

  it("DASH-1: has nothing when there is nothing to do", () => {
    expect(names(homeTodos([list("House", "todo", [])], NOW, null))).toEqual([true, []]);
  });
});

describe("allTodos", () => {
  const texts = (sections: ReturnType<typeof allTodos>) =>
    Object.fromEntries(
      sections.map((section) => [section.kind, section.items.map((todo) => todo.text).sort()]),
    );

  // #1816: a large to-dos card goes on past today, under the To-dos page's own headings.
  it("DASH-2: lists every open to-do under its due heading, past today too, from to-do lists only", () => {
    const sections = allTodos(LISTS, NOW, null);
    expect(sections.map((section) => section.kind)).toEqual([
      "overdue",
      "today",
      "tomorrow",
      "none",
    ]);
    expect(texts(sections)).toEqual({
      overdue: ["Bins", "Plumber"],
      today: ["Library", "Parcel"],
      tomorrow: ["Lawn"],
      none: ["Gutters"],
    });
  });

  it("DASH-2: keeps the on-screen members' to-dos and everyone's unassigned ones", () => {
    expect(texts(allTodos(LISTS, NOW, ["kit"]))).toEqual({
      overdue: ["Bins"],
      today: ["Library"],
      tomorrow: ["Lawn"],
      none: ["Gutters"],
    });
  });
});
