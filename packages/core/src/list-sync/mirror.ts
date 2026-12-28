// mirror.ts: what a list sync must do to make a remote list match a Lantern list, as a pure plan: which items
// to add, change, and remove there.

import type { RemoteItem } from "./target";

/** A Lantern item as the remote list should show it: its line of text, and whether it is checked. */
export interface WantedItem {
  readonly itemId: string;
  readonly summary: string;
  readonly done: boolean;
}

/** The plan: remote items to remove, linked ones to change, and Lantern items to add. */
export interface MirrorPlan {
  /** Remote items Lantern doesn't have: made there, or for an item since deleted or cleared. */
  readonly removes: readonly string[];
  readonly updates: readonly { readonly remoteId: string; readonly item: WantedItem }[];
  readonly adds: readonly WantedItem[];
  /** Each Lantern item's remote item after the plan, but for those added: links still true, and ones taken over. */
  readonly kept: ReadonlyMap<string, string>;
}

/**
 * The plan that makes the remote list Lantern's. Lantern is the master, so the mirror goes one way:
 *
 * - a live item linked to a remote item that still exists is changed there when its text or check differs;
 * - one without takes over a remote item with its text that no other item has (left from a sync that stopped before
 *   saving its links, or already there when the sync began), so nothing is removed and added again;
 * - an unchecked item with neither is added; a checked one isn't, since it would only be marked done there at once;
 * - every other remote item is removed: one made in the other service, or one for an item deleted, or checked and
 *   cleared, in Lantern. Changes made there are overwritten, as Settings says.
 *
 * The order of items isn't mirrored: the services that keep one each keep it differently.
 *
 * @param wanted - Lantern's live items, checked ones too.
 * @param remote - The remote list's items.
 * @param links - Each Lantern item's remote item, as last synced.
 * @returns The plan.
 */
export function planMirror(
  wanted: readonly WantedItem[],
  remote: readonly RemoteItem[],
  links: ReadonlyMap<string, string>,
): MirrorPlan {
  const byId = new Map(remote.map((item) => [item.id, item]));
  const used = new Set<string>();
  const kept = new Map<string, string>();
  const unlinked: WantedItem[] = [];
  // Links first, so an item taking over a remote item never takes one another item is linked to.
  for (const item of wanted) {
    const remoteId = links.get(item.itemId);
    // Two Lantern items never share a remote item; a second link to one is treated as none.
    if (remoteId === undefined || !byId.has(remoteId) || used.has(remoteId)) {
      unlinked.push(item);
      continue;
    }
    used.add(remoteId);
    kept.set(item.itemId, remoteId);
  }
  const adds: WantedItem[] = [];
  for (const item of unlinked) {
    const same = remote.find((there) => there.summary === item.summary && !used.has(there.id));
    if (same !== undefined) {
      used.add(same.id);
      kept.set(item.itemId, same.id);
    } else if (!item.done) {
      adds.push(item);
    }
  }
  const updates = wanted.flatMap((item) => {
    const remoteId = kept.get(item.itemId);
    const there = remoteId === undefined ? undefined : byId.get(remoteId);
    if (remoteId === undefined || there === undefined) return [];
    return there.summary === item.summary && there.done === item.done ? [] : [{ remoteId, item }];
  });
  const removes = remote.filter((item) => !used.has(item.id)).map((item) => item.id);
  return { removes, updates, adds, kept };
}

/**
 * Finds the remote items a service made for added items when it doesn't answer with their ids (Home Assistant), from
 * the list read again: each added item takes a new remote item with its text, in the order they were added.
 *
 * @param added - The items added, in order.
 * @param before - The remote ids known before the adds.
 * @param after - The remote list read again.
 * @returns Each added item's remote id, by Lantern item; one with no new remote item of its text is left out, to be
 *   added again at the next sync.
 */
export function matchAdded(
  added: readonly WantedItem[],
  before: ReadonlySet<string>,
  after: readonly RemoteItem[],
): Map<string, string> {
  const fresh = after.filter((item) => !before.has(item.id));
  const taken = new Set<string>();
  const matched = new Map<string, string>();
  for (const item of added) {
    const found = fresh.find(
      (candidate) => candidate.summary === item.summary && !taken.has(candidate.id),
    );
    if (found === undefined) continue;
    taken.add(found.id);
    matched.set(item.itemId, found.id);
  }
  return matched;
}
