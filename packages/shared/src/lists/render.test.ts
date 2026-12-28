// render.test.ts: a list as text or Markdown.

// Items with quantities and assignees, grocery items under their aisles in shop order, checked items only when asked,
// an empty list, Markdown's special characters escaped, and a to-do's due day and time in the household's locale; and
// one item's line from a translator's words, as list sync writes it.

import { describe, expect, it } from "vitest";
import { Temporal } from "../temporal";
import type { ListItem } from "../api/lists";
import {
  dueWhen,
  itemText,
  listFileName,
  listLabels,
  renderList,
  type RenderLabels,
} from "./render";

let n = 0;
const nextId = () => {
  n += 1;
  return `0190f3a0-0000-7000-8000-${String(n).padStart(12, "0")}`;
};
// An item with defaults: unchecked, no quantity, no aisle, nobody assigned.
const item = (text: string, extra: Partial<ListItem> = {}): ListItem => ({
  id: nextId(),
  listId: "0190f3a0-0000-7000-8000-000000000000",
  text,
  quantity: null,
  unit: null,
  category: null,
  assigneeIds: [],
  assigneeId: null,
  checked: false,
  checkedAt: null,
  sortOrder: n,
  recipeIds: [],
  dueDate: null,
  dueTime: null,
  note: null,
  ...extra,
});

const AISLE_NAMES = new Map([
  ["produce", "Fruit and vegetables"],
  ["dairy_eggs", "Dairy and eggs"],
]);

const labels: RenderLabels = {
  aisle: (aisle) => AISLE_NAMES.get(aisle) ?? aisle,
  quantity: (row) =>
    row.quantity === null
      ? ""
      : `${String(row.quantity)}${row.unit === null ? "" : ` ${row.unit}`}`,
  assignee: (id) => (id === "sam" ? "Sam" : id === "alex" ? "Alex" : null),
  due: (row) => {
    const when = dueWhen(row, "en-GB", "h24");
    return when === null ? "" : `due ${when}`;
  },
};

const grocery = [
  item("milk", { quantity: 2, unit: "l", category: "dairy_eggs", assigneeIds: ["sam"] }),
  item("bananas", { quantity: 6, category: "produce" }),
  item("birthday candles"),
  item("apples", {
    category: "produce",
    checked: true,
    checkedAt: Temporal.Instant.from("2032-02-11T10:00:00Z"),
  }),
];

describe("renderList", () => {
  it("LST-6: writes text with bullets, grocery items under their aisles in shop order", () => {
    expect(
      renderList({ name: "Grocery", type: "grocery" }, grocery, {
        format: "text",
        includeChecked: false,
        labels,
      }),
    ).toBe(
      [
        "Grocery",
        "",
        "Fruit and vegetables:",
        "• 6 bananas",
        "",
        "Dairy and eggs:",
        "• 2 l milk (Sam)",
        "",
        "other:",
        "• birthday candles",
        "",
      ].join("\n"),
    );
  });

  it("LST-6: writes Markdown with a title, aisle headings, and task items, checked ones only when asked", () => {
    const text = renderList({ name: "Grocery", type: "grocery" }, grocery, {
      format: "markdown",
      includeChecked: true,
      labels,
    });
    expect(text).toBe(
      [
        "# Grocery",
        "",
        "## Fruit and vegetables",
        "- [ ] 6 bananas",
        "- [x] apples",
        "",
        "## Dairy and eggs",
        "- [ ] 2 l milk (Sam)",
        "",
        "## other",
        "- [ ] birthday candles",
        "",
      ].join("\n"),
    );
  });

  // LST-10: an item reads as its product's name, with a grocery item's note after it.
  it("LST-10: writes a grocery item's product name and note", () => {
    const text = renderList(
      { name: "Grocery", type: "grocery" },
      [
        item("semi skimmed", {
          quantity: 2,
          unit: "l",
          category: "dairy_eggs",
          note: "organic",
          product: { id: "p", name: "Milk" },
        }),
      ],
      { format: "text", includeChecked: false, labels },
    );
    expect(text).toContain("• 2 l Milk, organic");
    // A grocery item's note without a product, and on one line however it was typed.
    const loose = renderList(
      { name: "Grocery", type: "grocery" },
      [item("eggs", { quantity: 12, note: "free range\nfrom the farm" })],
      { format: "text", includeChecked: false, labels },
    );
    expect(loose).toContain("• 12 eggs, free range from the farm\n");
  });

  it("LST-6: doesn't group a to-do list, and marks checked items in text", () => {
    const items = [
      item("Mow the lawn", { assigneeIds: ["sam"] }),
      item("Fix the bike", { checked: true }),
    ];
    expect(
      renderList({ name: "Jobs", type: "todo" }, items, {
        format: "text",
        includeChecked: true,
        labels,
      }),
    ).toBe("Jobs\n\n• Mow the lawn (Sam)\n✓ Fix the bike\n");
  });

  // A to-do for several people names each of them; a member the caller doesn't know (gone since) is left out.
  it("LST-8: names everyone a to-do is for", () => {
    const items = [item("Plan the party", { assigneeIds: ["alex", "gone", "sam"] })];
    expect(
      renderList({ name: "Jobs", type: "todo" }, items, {
        format: "markdown",
        includeChecked: false,
        labels,
      }),
    ).toBe("# Jobs\n\n- [ ] Plan the party (Alex, Sam)\n");
  });

  // #648's review: a board a browser cached before then isn't parsed again, so its items have no `assigneeIds`, and
  // sharing one threw; it names the one person it had instead.
  it("LST-8: names the one person of an item cached before a to-do could be for several", () => {
    const items = [item("Mow the lawn", { assigneeIds: undefined, assigneeId: "sam" })];
    expect(
      renderList({ name: "Jobs", type: "todo" }, items, {
        format: "text",
        includeChecked: false,
        labels,
      }),
    ).toBe("Jobs\n\n• Mow the lawn (Sam)\n");
  });

  it("writes only the title for an empty list", () => {
    expect(
      renderList({ name: "Trip", type: "generic" }, [], {
        format: "markdown",
        includeChecked: false,
        labels,
      }),
    ).toBe("# Trip\n");
  });

  // An item named like Markdown must stay text, not become a link, a heading, or emphasis.
  it("escapes Markdown's special characters in names and items", () => {
    const text = renderList(
      { name: "#1 [party]", type: "generic" },
      [item("*bold* _x_ <b> `code`")],
      {
        format: "markdown",
        includeChecked: false,
        labels,
      },
    );
    expect(text).toBe("# \\#1 \\[party\\]\n\n- [ ] \\*bold\\* \\_x\\_ \\<b\\> \\`code\\`\n");
  });
});

describe("a to-do's due day", () => {
  it("LST-8: follows the item, with its time when it has one, in the household's locale", () => {
    const todos = [
      item("Call the plumber", {
        assigneeIds: ["sam"],
        dueDate: Temporal.PlainDate.from("2031-10-24"),
      }),
      item("Book the vet", { dueDate: Temporal.PlainDate.from("2031-10-27"), dueTime: "18:30" }),
      item("Someday"),
    ];
    expect(
      renderList({ name: "Jobs", type: "todo" }, todos, {
        format: "text",
        includeChecked: false,
        labels,
      }),
    ).toBe(
      "Jobs\n\n• Call the plumber (Sam), due Fri 24 Oct\n• Book the vet, due Mon 27 Oct, 18:30\n• Someday\n",
    );
  });
});

describe("listLabels and itemText", () => {
  // The words a translator gives: the key and its count, so the test sees what was asked for.
  const words = {
    translate: (key: string, values?: Record<string, string | number>) =>
      values?.count === undefined ? key : `${key}#${String(values.count)}`,
  };

  it("LST-6: words an item's amount and unit through the translator, with its people, as the export does", () => {
    const names = new Map([["sam", "Sam"]]);
    const line = itemText(
      item("milk", { quantity: 2, unit: "l", assigneeIds: ["sam"] }),
      "grocery",
      listLabels(words, "en-GB", "h24", names),
    );
    expect(line).toBe("2 units.l#2 milk (Sam)");
    expect(itemText(item("bread"), "grocery", listLabels(words, "en-GB", "h24", names))).toBe(
      "bread",
    );
    expect(listLabels(words, "en-GB", "h24", names).aisle("produce")).toBe("lists.aisles.produce");
  });
});

// The household's clock, not the locale's, decides how a due time reads in exports, list sync, and the share dialog.
describe("dueWhen", () => {
  const due = {
    dueDate: Temporal.PlainDate.from("2025-10-24"),
    dueTime: "18:30",
  };

  it("LST-8: reads a due time on a 24-hour clock in a 12-hour locale", () => {
    expect(dueWhen(due, "en-US", "h24")).toBe("Fri, Oct 24, 18:30");
  });

  it("LST-8: reads a due time on a 12-hour clock in a 24-hour locale", () => {
    expect(dueWhen(due, "en-GB", "h12")).toMatch(/^Fri 24 Oct, 6:30\spm$/i);
  });

  it("LST-8: words the hour after midnight as 00 on a 24-hour clock (h23, not h24)", () => {
    expect(dueWhen({ ...due, dueTime: "00:15" }, "en-US", "h24")).toBe("Fri, Oct 24, 00:15");
  });

  it("LST-8: gives the day alone without a time, and null without a day", () => {
    expect(dueWhen({ ...due, dueTime: null }, "en-GB", "h24")).toBe("Fri 24 Oct");
    expect(dueWhen({ dueDate: null, dueTime: null }, "en-GB", "h24")).toBeNull();
  });

  it("LST-6: listLabels passes the clock on to the due words", () => {
    const clockLabels = listLabels(
      { translate: (key, values) => `${key} ${String(values?.when)}` },
      "en-US",
      "h24",
      new Map(),
    );
    expect(clockLabels.due(item("Book the vet", { dueDate: due.dueDate, dueTime: "18:30" }))).toBe(
      "lists.due Fri, Oct 24, 18:30",
    );
  });
});

// The app now saves a list's download itself (#1399), so it must name the file as the server's export does.
describe("listFileName", () => {
  it("LST-1: keeps letters, digits, spaces, underscores, and hyphens, with the format's extension", () => {
    expect(listFileName("Grocery: week 45!", "markdown")).toBe("Grocery week 45.md");
    expect(listFileName("Ferienhaus-Einkäufe", "text")).toBe("Ferienhaus-Einkäufe.txt");
    expect(listFileName("🛒!!", "text")).toBe("list.txt");
  });
});
