// permissions.test.ts: the permission table, every row against every column, plus the "own only" cells, the display
// toggles, and what nobody may do.

import {
  DEFAULT_DISPLAY_PERMISSIONS,
  PERMISSION_ACTIONS,
  type MemberRole,
  type PermissionAction,
} from "@app/shared";
import { describe, expect, it } from "vitest";
import { ForbiddenError } from "./errors";
import { authorize, can } from "./permissions";
import type { Principal } from "./principal";

const ME = "11111111-1111-7111-8111-111111111111";
const OTHER = "22222222-2222-7222-8222-222222222222";

/**
 * A signed-in member.
 *
 * @param role - Their role.
 * @returns The principal.
 */
function member(role: MemberRole): Principal {
  return { kind: "user", userId: "u1", memberId: ME, role };
}

/**
 * A display without a PIN.
 *
 * @param permissions - Its toggles; the defaults unless given.
 * @returns The principal.
 */
function display(permissions = DEFAULT_DISPLAY_PERMISSIONS): Principal {
  return { kind: "device", deviceId: "d1", permissions };
}

/**
 * MEM-1's table, one line per row, columns Admin, Adult, Child (own login), Display (no PIN), Contributor.
 * `own` is "Own only"; `setting` is "Per-display setting (default on)".
 */
type Cell = "yes" | "no" | "own" | "setting";
const TABLE: Record<PermissionAction, [Cell, Cell, Cell, Cell, Cell]> = {
  "settings.manage": ["yes", "no", "no", "no", "no"],
  "events.write": ["yes", "yes", "no", "setting", "no"],
  "activities.write": ["yes", "yes", "no", "no", "no"],
  "activities.complete": ["yes", "yes", "own", "yes", "no"],
  "rewards.request": ["yes", "yes", "own", "yes", "no"],
  "approvals.decide": ["yes", "yes", "no", "no", "no"],
  "lists.write": ["yes", "yes", "yes", "setting", "no"],
  "records.delete": ["yes", "yes", "no", "no", "no"],
  "household.read": ["yes", "yes", "yes", "yes", "yes"],
  "records.read": ["yes", "yes", "yes", "yes", "no"],
  "members.pin": ["yes", "own", "no", "no", "no"],
  "feeds.manage": ["yes", "yes", "no", "no", "no"],
  "budget.manage": ["yes", "yes", "no", "no", "no"],
  "household.export": ["yes", "no", "no", "no", "no"],
};

const COLUMNS: [string, Principal][] = [
  ["admin", member("admin")],
  ["adult", member("adult")],
  ["child", member("child")],
  ["display", display()],
  ["contributor", member("contributor")],
];

describe("MEM-1: can", () => {
  it("covers every action", () => {
    expect(Object.keys(TABLE).sort()).toEqual([...PERMISSION_ACTIONS].sort());
  });

  for (const action of PERMISSION_ACTIONS) {
    for (const [index, [column, principal]] of COLUMNS.entries()) {
      const cell = TABLE[action][index] ?? "no";
      it(`${action}: ${column} is ${cell}`, () => {
        switch (cell) {
          case "yes":
          case "setting":
            expect(can(principal, action)).toBe(true);
            expect(can(principal, action, { memberId: OTHER })).toBe(true);
            break;
          case "no":
            expect(can(principal, action)).toBe(false);
            expect(can(principal, action, { memberId: ME })).toBe(false);
            break;
          case "own":
            expect(can(principal, action, { memberId: ME })).toBe(true);
            expect(can(principal, action, { memberId: OTHER })).toBe(false);
            expect(can(principal, action)).toBe(false);
            break;
        }
      });
    }
  }

  it("lets a display's toggles switch events and lists off, and nothing else", () => {
    const locked = display({ editEvents: false, editLists: false });
    expect(can(locked, "events.write")).toBe(false);
    expect(can(locked, "lists.write")).toBe(false);
    expect(can(locked, "activities.complete", { memberId: OTHER })).toBe(true);
    expect(can(display({ editEvents: true, editLists: false }), "events.write")).toBe(true);
  });

  it("gives an elevated display the member's column", () => {
    const elevated: Principal = {
      kind: "device-elevated",
      deviceId: "d1",
      memberId: ME,
      role: "adult",
    };
    expect(can(elevated, "events.write")).toBe(true);
    expect(can(elevated, "records.delete")).toBe(true);
    expect(can(elevated, "settings.manage")).toBe(false);
    expect(can(elevated, "members.pin", { memberId: ME })).toBe(true);
    expect(can(elevated, "members.pin", { memberId: OTHER })).toBe(false);
    // BUD-1: a budget never shows on a wall screen, whoever unlocked it.
    expect(can(elevated, "budget.manage")).toBe(false);
  });

  // #1757: the export and the backups hold every budget, and a backup the password and PIN hashes, so an admin's PIN
  // watched at the wall must not hand them out, though the same admin signed in may take them.
  it("never lets a display take the household's data in bulk, even with an admin's PIN", () => {
    const elevatedAdmin: Principal = {
      kind: "device-elevated",
      deviceId: "d1",
      memberId: ME,
      role: "admin",
    };
    expect(can(elevatedAdmin, "settings.manage")).toBe(true);
    expect(can(elevatedAdmin, "household.export")).toBe(false);
    // #1766: nor a calendar feed, a secret link to the calendars it names.
    expect(can(elevatedAdmin, "feeds.manage")).toBe(false);
    expect(can(member("adult"), "feeds.manage")).toBe(true);
    expect(can(display(), "household.export")).toBe(false);
    expect(can(member("admin"), "household.export")).toBe(true);
  });

  it("refuses everything to anonymous requests and to logins without an active member", () => {
    const unlinked: Principal = { kind: "user", userId: "u1", memberId: null, role: null };
    for (const action of PERMISSION_ACTIONS) {
      expect(can({ kind: "anonymous" }, action, { memberId: ME })).toBe(false);
      expect(can(unlinked, action, { memberId: ME })).toBe(false);
    }
  });
});

describe("authorize", () => {
  it("returns when allowed and throws a coded ForbiddenError otherwise", () => {
    expect(() => {
      authorize(member("adult"), "events.write");
    }).not.toThrow();
    expect(() => {
      authorize(member("adult"), "settings.manage");
    }).toThrow(expect.objectContaining({ code: "admin_only" }) as Error);
    expect(() => {
      authorize(display(), "records.delete");
    }).toThrow(expect.objectContaining({ code: "pin_required" }) as Error);
    // No PIN opens the budget on a display, so none is asked for.
    expect(() => {
      authorize(display(), "budget.manage");
    }).toThrow(expect.not.objectContaining({ code: "pin_required" }) as Error);
    // An admin's PIN at the wall hears that no display may, not "Only an admin can do this".
    const elevatedAdmin: Principal = {
      kind: "device-elevated",
      deviceId: "d1",
      memberId: ME,
      role: "admin",
    };
    for (const principal of [elevatedAdmin, display()]) {
      expect(() => {
        authorize(principal, "household.export");
      }).toThrow(expect.objectContaining({ code: undefined }) as Error);
    }
    expect(() => {
      authorize(member("adult"), "household.export");
    }).toThrow(expect.objectContaining({ code: "admin_only" }) as Error);
    expect(() => {
      authorize(member("child"), "events.write");
    }).toThrow(ForbiddenError);
    expect(() => {
      authorize(member("child"), "events.write");
    }).toThrow(expect.objectContaining({ code: undefined }) as Error);
  });
});
