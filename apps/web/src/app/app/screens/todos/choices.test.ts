// choices.test.ts: the list panel's choices: each to-do list's open count in board order, and their total for All
// to-dos, with the waiting writes the board has folded in.

import { describe, expect, it } from "vitest";
import type { ListView } from "@/lib/offline-lists";
import { listChoices } from "./choices";

const list = (id: string, uncheckedCount: number): ListView => ({
  id,
  name: `List ${id}`,
  color: "teal",
  icon: "✅",
  type: "todo",
  isDefaultGrocery: false,
  sortOrder: 0,
  uncheckedCount,
  items: [],
});

describe("listChoices", () => {
  it("LST-8: gives each list its open count, in board order, and the total", () => {
    const { total, lists } = listChoices([list("a", 3), list("b", 0), list("c", 2)]);
    expect(lists.map((choice) => [choice.id, choice.count])).toEqual([
      ["a", 3],
      ["b", 0],
      ["c", 2],
    ]);
    expect(lists[0]).toMatchObject({ name: "List a", icon: "✅", color: "teal" });
    expect(total).toBe(5);
  });

  it("LST-8: counts nothing before a to-do list exists", () => {
    expect(listChoices([])).toEqual({ total: 0, lists: [] });
  });
});
