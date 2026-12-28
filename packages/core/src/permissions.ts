// permissions.ts: the permission matrix as one function, `can`, that every handler asks before it changes anything.

// The table in SPEC Section 6.2 is transcribed below row by row; keep the two in step.

import {
  NOT_IN_PLAN,
  type DisplayPermissions,
  type MemberRole,
  type PermissionAction,
} from "@app/shared";
import { ForbiddenError } from "./errors";
import type { Principal } from "./principal";

/**
 * One cell of the table: allowed, refused, or allowed only for the member's own things (`own`), which needs the
 * member the action is for in the context.
 */
type Cell = "yes" | "no" | "own";

/** A display's cell can also defer to one of its no-PIN toggles. */
type DisplayCell = Cell | keyof DisplayPermissions;

/** One row: a cell per column of the table. */
interface Row {
  readonly admin: Cell;
  readonly adult: Cell;
  readonly child: Cell;
  readonly display: DisplayCell;
  readonly contributor: Cell;
}

/**
 * The MEM-1 table. The first nine rows are SPEC Section 6.2 verbatim; `household.read` is what the spec implies by
 * giving every column something to do, and `records.read` what APP-5 implies by giving the contributor only photos
 * (docs/decisions/629-records-read.md), `members.pin` follows DSP-4 (only adults and admins have PINs, and an admin
 * manages everyone's), and `feeds.manage` follows CAL-12 ("adults create ICS feeds"; a feed's link can carry the
 * household's calendar anywhere, so no child and no display, even with a PIN, #1766), and `budget.manage` follows
 * BUD-1, as does `household.export`, split from `settings.manage` so no display takes it (#1757). Lists and meals map
 * onto these rows without new ones (docs/decisions/218-m4-permissions.md).
 */
const MATRIX: Readonly<Record<PermissionAction, Row>> = {
  "settings.manage": { admin: "yes", adult: "no", child: "no", display: "no", contributor: "no" },
  "events.write": {
    admin: "yes",
    adult: "yes",
    child: "no",
    display: "editEvents",
    contributor: "no",
  },
  "activities.write": { admin: "yes", adult: "yes", child: "no", display: "no", contributor: "no" },
  "activities.complete": {
    admin: "yes",
    adult: "yes",
    child: "own",
    display: "yes",
    contributor: "no",
  },
  "rewards.request": {
    admin: "yes",
    adult: "yes",
    child: "own",
    display: "yes",
    contributor: "no",
  },
  "approvals.decide": { admin: "yes", adult: "yes", child: "no", display: "no", contributor: "no" },
  "lists.write": {
    admin: "yes",
    adult: "yes",
    child: "yes",
    display: "editLists",
    contributor: "no",
  },
  "records.delete": { admin: "yes", adult: "yes", child: "no", display: "no", contributor: "no" },
  "household.read": {
    admin: "yes",
    adult: "yes",
    child: "yes",
    display: "yes",
    contributor: "yes",
  },
  "records.read": {
    admin: "yes",
    adult: "yes",
    child: "yes",
    display: "yes",
    contributor: "no",
  },
  "members.pin": { admin: "yes", adult: "own", child: "no", display: "no", contributor: "no" },
  "feeds.manage": { admin: "yes", adult: "yes", child: "no", display: "no", contributor: "no" },
  "budget.manage": { admin: "yes", adult: "yes", child: "no", display: "no", contributor: "no" },
  "household.export": {
    admin: "yes",
    adult: "no",
    child: "no",
    display: "no",
    contributor: "no",
  },
};

/**
 * Actions a display never takes, even while an adult's PIN elevates it to their column: a budget is private to its
 * adult (BUD-1), and a wall screen is seen by the whole household; and the household's data in bulk (the export, a
 * backup, a linked household's copies) holds every budget and, in a backup, the password and PIN hashes, while a PIN
 * is short and can be watched at the wall (#1757); and a calendar feed is a secret link that carries the calendars it
 * names to whoever holds it, data leaving the house the same way (#1766).
 */
const NEVER_ON_DISPLAYS: ReadonlySet<PermissionAction> = new Set([
  "budget.manage",
  "household.export",
  "feeds.manage",
]);

/** What an action is about, where the answer depends on it. */
export interface PermissionContext {
  /**
   * The member the action is for or credited to: whose chore is completed, whose reward is requested, whose PIN is
   * set. Needed wherever the table says "own only"; without it, an "own only" cell refuses.
   */
  readonly memberId?: string | null;
}

/**
 * Whether a principal may perform an action (MEM-1). Pure: the principal carries the member's role and the display's
 * toggles already. An elevated display takes its member's column, except for the actions no display takes.
 *
 * @param principal - Who is asking.
 * @param action - What they want to do.
 * @param context - Whose thing it concerns, for the "own only" cells.
 * @returns True when the table allows it. Anonymous requests and logins without an active member get nothing.
 */
export function can(
  principal: Principal,
  action: PermissionAction,
  context: PermissionContext = {},
): boolean {
  const row = MATRIX[action];
  switch (principal.kind) {
    case "anonymous":
      return false;
    case "user":
      return principal.memberId === null || principal.role === null
        ? false
        : allows(row[principal.role], principal.memberId, context);
    case "device": {
      const cell = row.display;
      return cell === "yes" || cell === "no" || cell === "own"
        ? allows(cell, null, context)
        : principal.permissions[cell];
    }
    case "device-elevated":
      return (
        !NEVER_ON_DISPLAYS.has(action) && allows(row[principal.role], principal.memberId, context)
      );
  }
}

/**
 * Like {@link can}, but throws, for handlers.
 *
 * @param principal - Who is asking.
 * @param action - What they want to do.
 * @param context - Whose thing it concerns.
 * @throws ForbiddenError when the table refuses: `forbidden` for any display asking for what no display does (the
 *   budget, the household's data in bulk), elevated or not; code `admin_only` for a row only admins have,
 *   `pin_required` for a display without a PIN (an elevation might allow it), `forbidden` otherwise.
 */
export function authorize(
  principal: Principal,
  action: PermissionAction,
  context: PermissionContext = {},
): void {
  // A display beyond the household's plan (HOST-1) does nothing until another is revoked or the plan changes.
  const display = principal.kind === "device" || principal.kind === "device-elevated";
  if (display && principal.overPlan) {
    throw new ForbiddenError("This household's plan has one wall display.", NOT_IN_PLAN);
  }
  // Said plainly, before the table's other refusals: an elevated admin would otherwise hear "Only an admin can do this".
  if (display && NEVER_ON_DISPLAYS.has(action)) {
    throw new ForbiddenError("A wall display can't do this, even with a PIN.");
  }
  if (can(principal, action, context)) return;
  const row = MATRIX[action];
  if (row.adult === "no" && row.admin === "yes" && row.contributor === "no") {
    throw new ForbiddenError("Only an admin can do this.", "admin_only");
  }
  // A PIN never helps with what no display does, so a display is told it can't, not asked for one.
  if (principal.kind === "device" && !NEVER_ON_DISPLAYS.has(action)) {
    throw new ForbiddenError("Enter a PIN first.", "pin_required");
  }
  throw new ForbiddenError("You can't do this.");
}

/**
 * Evaluates one cell.
 *
 * @param cell - The cell.
 * @param memberId - The principal's member, for `own`; a display without a PIN has none.
 * @param context - Whose thing it concerns.
 * @returns True when the cell allows it.
 */
function allows(cell: Cell, memberId: string | null, context: PermissionContext): boolean {
  switch (cell) {
    case "yes":
      return true;
    case "no":
      return false;
    case "own":
      return memberId !== null && context.memberId === memberId;
  }
}

/** The roles, for tests that walk the table. */
export const MEMBER_ROLES: readonly MemberRole[] = ["admin", "adult", "child", "contributor"];
