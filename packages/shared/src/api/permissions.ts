// permissions.ts: the actions of the permission matrix, and the toggles a display has for acting without a PIN.

// The matrix itself (who may do what) lives in @app/core, which decides; clients use these to ask and to hide what the
// answer would refuse.

import * as z from "zod";

/**
 * One row of the MEM-1 table, plus four the spec implies. Each names a kind of action, not an endpoint; the server
 * maps every endpoint to one of them. Lists and meals add no actions of their own
 * (docs/decisions/218-m4-permissions.md).
 *
 * - `settings.manage`: system settings, integrations, displays, accounts, and members.
 * - `events.write`: create or edit events.
 * - `activities.write`: create or edit chores, routines, habits, rewards, point bonuses and penalties, recipes and
 *   recipe imports, meal plans, meal slots, template weeks, products and an item's category, and stores.
 * - `activities.complete`: complete chores and routines, log habits.
 * - `rewards.request`: request a reward.
 * - `approvals.decide`: approve redemptions and chore approvals.
 * - `lists.write`: create and edit lists, and every item write: add, edit, check, move, delete with undo, clear
 *   checked, and adding meals to the grocery list.
 * - `records.delete`: delete events, chores, lists (never the default Grocery list), recipes, template weeks,
 *   products, stores, photos, or other records.
 * - `household.read` (implied): read the household itself, its members, and its photos, which every member and display
 *   may.
 * - `records.read` (implied by APP-5): read the household's records (events, chores, routines, points, lists,
 *   products, stores, meals, recipes, and the dashboard), which everyone but the contributor may
 *   (docs/decisions/629-records-read.md).
 * - `members.pin` (implied by DSP-4): set a member's PIN.
 * - `feeds.manage` (implied by CAL-12): list, make, change, and revoke outbound calendar feeds. Never a display, even
 *   with a PIN (#1766): a feed's link carries the calendars it names to whoever holds it.
 * - `budget.manage` (BUD-1): keep a budget of one's own and read those shared with one; which budget is decided by
 *   `budgetAccess`. Admins and adults only, and never a display, even with a PIN.
 * - `household.export` (BUD-1, #1757): send the household's data out in bulk: download the export or a backup, list or
 *   make backups, link to another household, or share a calendar or album with one. Admins only, and never a display,
 *   even with an admin's PIN, since the export and a backup hold every private budget and a PIN can be watched at the
 *   wall.
 */
export const PERMISSION_ACTIONS = [
  "settings.manage",
  "events.write",
  "activities.write",
  "activities.complete",
  "rewards.request",
  "approvals.decide",
  "lists.write",
  "records.delete",
  "household.read",
  "records.read",
  "members.pin",
  "feeds.manage",
  "budget.manage",
  "household.export",
] as const;

/** An action, as a schema. */
export const permissionActionSchema = z.enum(PERMISSION_ACTIONS);

/**
 * What a display may do without a PIN, where MEM-1 says "per-display setting (default on)": `permissions` in each
 * display's settings.
 */
export const displayPermissionsSchema = z.object({
  /** Create or edit events. */
  editEvents: z.boolean().default(true),
  /** Edit lists and their items: everything `lists.write` covers (docs/decisions/218-m4-permissions.md). */
  editLists: z.boolean().default(true),
});

/** The defaults: both toggles on. */
export const DEFAULT_DISPLAY_PERMISSIONS: DisplayPermissions = {
  editEvents: true,
  editLists: true,
};

export type PermissionAction = z.infer<typeof permissionActionSchema>;
export type DisplayPermissions = z.infer<typeof displayPermissionsSchema>;
