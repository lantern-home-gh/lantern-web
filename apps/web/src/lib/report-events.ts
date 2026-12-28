// report-events.ts: the named events whose fields are worked out from what a screen holds: a list item's way in and
// list, a transaction's parts and split, a recipe's source, and the cards a layout shows.

// TEL-2 (#1874, SPEC Section 6.21). Only counts, booleans, and choices from each event's fixed set go in; nothing a
// person typed. `reportEvent` checks each against its schema again before it's kept.
import type { ReportEvent } from "@app/shared";

/** The ways an item is added to a list. */
type ItemVia = "quick-add" | "voice" | "suggestion" | "meals" | "editor";

/**
 * A list item added: how, and to which kind of list.
 *
 * @param via - How it came.
 * @param listType - The list's type.
 * @returns The event.
 */
export function listItemEvent(via: ItemVia, listType: string): ReportEvent {
  const list = listType === "grocery" || listType === "todo" ? listType : "other";
  return { name: "list.item_added", fields: { via, list } };
}

/** A transaction as written: its parts, and the split of each or of the whole. */
interface EntryShape {
  readonly parts?: readonly { readonly split?: unknown }[] | null;
  readonly split?: unknown;
}

/**
 * A transaction added: how, how many categories it's spread over, and whether it's split with another adult.
 *
 * @param via - How it came.
 * @param entry - The transaction as written.
 * @returns The event.
 */
export function budgetEntryEvent(
  via: "quick-add" | "editor" | "receipt" | "import",
  entry: EntryShape,
): ReportEvent {
  const parts = entry.parts ?? [];
  const split =
    (entry.split !== undefined && entry.split !== null) ||
    parts.some((part) => part.split !== undefined && part.split !== null);
  return { name: "budget.entry_added", fields: { via, parts: Math.max(1, parts.length), split } };
}

/**
 * A recipe imported from a link: a TikTok, Instagram, Facebook, or YouTube post's caption, or a recipe page.
 *
 * @param sourceUrl - The recipe's source, as saved.
 * @returns The event.
 */
export function linkImportEvent(sourceUrl: string | null): ReportEvent {
  return { name: "recipe.imported", fields: { source: isPost(sourceUrl) ? "caption" : "link" } };
}

/**
 * Whether a recipe's source is a social post, whose recipe was read from its caption.
 *
 * @param sourceUrl - The source, as saved.
 * @returns True for tiktok.com, instagram.com, facebook.com, youtube.com, and their subdomains.
 */
function isPost(sourceUrl: string | null): boolean {
  if (sourceUrl === null) return false;
  try {
    return /(?:^|\.)(?:tiktok|instagram|facebook|youtube)\.com$/u.test(new URL(sourceUrl).hostname);
  } catch {
    return false;
  }
}

/**
 * Home's layout saved: for which devices, and how many cards it shows.
 *
 * @param devices - All my devices, or this one.
 * @param layout - The layout saved.
 * @returns The event.
 */
export function homeEvent(
  devices: "all" | "this-device",
  layout: readonly { readonly visible: boolean }[],
): ReportEvent {
  return {
    name: "home.customised",
    fields: { devices, cards: layout.filter((entry) => entry.visible).length },
  };
}
