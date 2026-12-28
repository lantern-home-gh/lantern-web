// recent-merchants.ts: the merchants this device added transactions with most recently, which quick add's merchant
// field lists first; kept in localStorage, a per-device convenience.

/** Where the list is kept. */
const STORAGE_KEY = "lantern.budget.recent-merchants";

/** How many are kept. */
const KEPT = 8;

/**
 * The list with a merchant used now: first, once.
 *
 * @param list - The list, most recent first.
 * @param id - The merchant used.
 * @returns The list.
 */
export function withRecent(list: readonly string[], id: string): string[] {
  return [id, ...list.filter((each) => each !== id)].slice(0, KEPT);
}

/**
 * The list as kept on this device.
 *
 * @returns Merchants' ids, most recent first; none when storage can't be read.
 */
export function readRecentMerchants(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((each): each is string => typeof each === "string").slice(0, KEPT)
      : [];
  } catch {
    return [];
  }
}

/**
 * Keeps a merchant as used now.
 *
 * @param id - The merchant.
 * @returns The list as now kept.
 * Side effects: writes localStorage, where it can.
 */
export function rememberMerchant(id: string): string[] {
  const list = withRecent(readRecentMerchants(), id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // A private window or blocked storage: the list lasts this page.
  }
  return list;
}
