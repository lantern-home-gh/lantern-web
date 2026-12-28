// render.ts: a list as text or Markdown, for the export route and the share sheet: one line per item with its quantity,
// its people, and a to-do's due day, grocery items under their aisles, and checked items only when asked.

// Words come from the caller, so the rendering is the same in any language. One item's line alone is also how list
// sync writes it into another service.

import { AISLES, itemAssignees, type Aisle, type ListItem, type ListType } from "../api/lists";
import { formatQuantity, unitCount } from "../recipes/units";
import { Temporal } from "../temporal";
import { itemName } from "./item-name";

/** What the renderer is told in the reader's language. */
export interface RenderLabels {
  /** An aisle's heading. */
  readonly aisle: (aisle: Aisle) => string;
  /** An item's quantity and unit, such as "2 l"; empty for none. */
  readonly quantity: (item: ListItem) => string;
  /** A person's name, or null when the member isn't known. */
  readonly assignee: (memberId: string) => string | null;
  /** A to-do's due words, such as "due Fri 24 Oct" (with `dueWhen`); empty for none. */
  readonly due: (item: ListItem) => string;
}

/** How to render. */
export interface RenderOptions {
  readonly format: "text" | "markdown";
  /** Whether checked items are included, marked as done. */
  readonly includeChecked: boolean;
  readonly labels: RenderLabels;
}

/** Characters Markdown would read as formatting inside an item. */
const MARKDOWN_SPECIAL = /[\\`*_[\]<>~#|]/g;

/**
 * Escapes text for a Markdown line.
 *
 * @param text - Plain text.
 * @returns The text, with formatting characters escaped.
 */
function escapeMarkdown(text: string): string {
  return text.replace(MARKDOWN_SPECIAL, (character) => `\\${character}`);
}

/** The household's clock, as `household.timeFormat` stores it. */
export type ListTimeFormat = "h12" | "h24";

/**
 * A to-do's due day and time in a locale, for the caller's "due …" words.
 *
 * @param item - The item.
 * @param locale - The household's locale.
 * @param timeFormat - The household's clock, which wins over the locale's own: an en-US household on 24 hours reads
 *   "18:00", not "6:00 PM".
 * @returns Such as "Fri 24 Oct, 18:00" in en-GB, or null for an item without a due day.
 */
export function dueWhen(
  item: Pick<ListItem, "dueDate" | "dueTime">,
  locale: string,
  timeFormat: ListTimeFormat,
): string | null {
  if (item.dueDate === null) return null;
  const day = item.dueDate.toLocaleString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  if (item.dueTime === null) return day;
  const time = Temporal.PlainTime.from(item.dueTime).toLocaleString(locale, {
    hour: "numeric",
    minute: "2-digit",
    // Intl's 24-hour cycle is h23 (00:00 to 23:59), as the To-dos chips' (`dueText`).
    hourCycle: timeFormat === "h24" ? "h23" : "h12",
  });
  return `${day}, ${time}`;
}

/**
 * One item's words: quantity, name (its product's, LST-10), a grocery item's note, everyone it is for in brackets, and
 * a to-do's due day.
 *
 * @param item - The item.
 * @param type - Its list's type: only a grocery item's note goes on the line.
 * @param labels - The caller's words.
 * @param escape - Escapes the item's own text, the people's names, and the due words.
 * @returns Such as "2 l milk, semi-skimmed (Sam)", or "Plan the party (Sam, Alex), due Fri 24 Oct".
 */
function itemLine(
  item: ListItem,
  type: ListType,
  labels: RenderLabels,
  escape: (text: string) => string,
): string {
  const quantity = labels.quantity(item);
  // Every person the caller knows, in the item's order; a member it doesn't know is left out.
  const names = itemAssignees(item).flatMap((id) => {
    const name = labels.assignee(id);
    return name === null ? [] : [escape(name)];
  });
  const due = labels.due(item);
  const name = itemName(item);
  // A grocery item's note ("semi-skimmed") reads with its name, on the one line; a to-do's longer note stays on the
  // board.
  const note =
    type === "grocery" && item.note !== null ? `, ${escape(item.note.replace(/\s+/g, " "))}` : "";
  return (
    [quantity, escape(name) + note].filter((part) => part !== "").join(" ") +
    (names.length === 0 ? "" : ` (${names.join(", ")})`) +
    (due === "" ? "" : `, ${escape(due)}`)
  );
}

/**
 * One item's words as plain text, as a list's line shows them, for list sync's remote items (LST-6).
 *
 * @param item - The item.
 * @param type - Its list's type.
 * @param labels - The caller's words.
 * @returns Such as "2 l milk, semi-skimmed (Sam)".
 */
export function itemText(item: ListItem, type: ListType, labels: RenderLabels): string {
  return itemLine(item, type, labels, (text) => text);
}

/**
 * A translator over Lantern's messages (`serverTranslator`, `workerTranslator`). A method, so use-intl's translator,
 * whose keys are the messages' own, fits where any key is passed.
 */
export interface ListWords {
  translate(key: string, values?: Record<string, string | number>): string;
}

/**
 * The renderer's words from a translator over Lantern's messages, so the export route and list sync word a list
 * alike: aisles, units agreeing with their amounts, people's names, and a to-do's due day.
 *
 * @param words - The translator.
 * @param locale - The household's locale, for numbers and dates.
 * @param timeFormat - The household's clock, for a to-do's due time.
 * @param memberNames - Each person's name by member id.
 * @returns The labels.
 */
export function listLabels(
  words: ListWords,
  locale: string,
  timeFormat: ListTimeFormat,
  memberNames: ReadonlyMap<string, string>,
): RenderLabels {
  const translate = (key: string, values?: Record<string, string | number>) =>
    words.translate(key, values);
  return {
    aisle: (aisle) => translate(`lists.aisles.${aisle}`),
    assignee: (memberId) => memberNames.get(memberId) ?? null,
    due: (item) => {
      const when = dueWhen(item, locale, timeFormat);
      return when === null ? "" : translate("lists.due", { when });
    },
    quantity: (item) => {
      const amount = formatQuantity(item.quantity, null, item.unit, locale);
      if (item.unit === null) return amount;
      // The unit agrees with the amount as on screen (unitCount); the text leaves Lantern, so a plain space.
      const name = translate(`units.${item.unit}`, { count: unitCount(item.quantity, null) });
      return amount === "" ? name : `${amount} ${name}`;
    },
  };
}

/**
 * The items in groups: by aisle in shop order for a grocery list (items without one last), one group otherwise.
 *
 * @param type - The list's type.
 * @param items - The items, in order.
 * @returns The groups, each with its aisle (null for none, or for a list that isn't grocery).
 */
function groups(
  type: ListType,
  items: readonly ListItem[],
): { aisle: Aisle | null; items: ListItem[] }[] {
  if (type !== "grocery") return items.length === 0 ? [] : [{ aisle: null, items: [...items] }];
  // AISLES is in shop order, with `other` last.
  return AISLES.map((aisle) => ({
    aisle,
    items: items.filter((item) => (item.category ?? "other") === aisle),
  })).filter((group) => group.items.length > 0);
}

/**
 * The name a list's download is saved as: the list's name with its letters, digits, spaces, underscores, and hyphens
 * kept, or "list" when nothing is left, and the format's extension. The server's export and the app's own download
 * (#1399) name it the same.
 *
 * @param name - The list's name.
 * @param format - The file's format.
 * @returns The file name.
 */
export function listFileName(name: string, format: "markdown" | "text"): string {
  return `${name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "list"}.${format === "markdown" ? "md" : "txt"}`;
}

/**
 * Renders a list.
 *
 * @param list - Its name and type.
 * @param list.name - The list's name, the title.
 * @param list.type - Grocery lists are grouped by aisle.
 * @param items - Its items, in board order.
 * @param options - The format, whether checked items are included, and the caller's words.
 * @returns The text: plain lines with bullets, or a Markdown title, aisle headings, and task items.
 */
export function renderList(
  list: { readonly name: string; readonly type: ListType },
  items: readonly ListItem[],
  options: RenderOptions,
): string {
  const shown = items.filter((item) => options.includeChecked || !item.checked);
  const markdown = options.format === "markdown";
  const escape = markdown ? escapeMarkdown : (text: string) => text;
  const lines = [markdown ? `# ${escapeMarkdown(list.name)}` : list.name];
  for (const group of groups(list.type, shown)) {
    lines.push("");
    if (group.aisle !== null) {
      const heading = options.labels.aisle(group.aisle);
      lines.push(markdown ? `## ${escapeMarkdown(heading)}` : `${heading}:`);
    }
    for (const item of group.items) {
      const line = itemLine(item, list.type, options.labels, escape);
      lines.push(
        markdown
          ? `- [${item.checked ? "x" : " "}] ${line}`
          : `${item.checked ? "✓" : "•"} ${line}`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}
