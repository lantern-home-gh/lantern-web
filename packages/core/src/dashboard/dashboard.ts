// dashboard.ts: Home's layout for whoever is looking: a member's own, kept on the server so it follows them from device
// to device, a display's own, or the household's.

// docs/decisions/495-dashboard-arrangements.md and 1797-dashboard-layout.md. Every read places each card on the grid
// (`layoutCards`) and carries the scale.

import {
  DASHBOARD_SCALE,
  deviceSettingsSchema,
  layoutCards,
  storedArrangementSchema,
  storedScaleSchema,
  type Dashboard,
  type DashboardEntry,
  type DashboardUpdate,
} from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { ForbiddenError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * The member whose own arrangement a principal keeps: a signed-in person's. A display's, with a PIN entered too, is in
 * its settings, since the screen is the household's, not the member's who unlocked it.
 *
 * @param principal - Who is asking, already allowed to read the household.
 * @returns Their member id.
 * @throws ForbiddenError for a display.
 */
function ownerOf(principal: Principal): string {
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("A display's arrangement is in its settings, under Displays.");
  }
  return principal.memberId;
}

/**
 * The household's layout, complete, and its scale.
 *
 * @param db - The database.
 * @returns Every card, in order and placed.
 */
async function householdDashboard(db: Db): Promise<Dashboard> {
  const settings = await getHouseholdSettings(db);
  return {
    cards: layoutCards(settings.dashboard),
    scale: settings.dashboardScale,
    source: "household",
  };
}

/**
 * A display's own layout and its scale, from its settings (#813).
 *
 * @param db - The database.
 * @param deviceId - The display.
 * @returns Its layout as stored and its scale, or none: the household's.
 */
async function displayLayout(
  db: Db,
  deviceId: string,
): Promise<{ cards: DashboardEntry[]; scale: number } | undefined> {
  const row = await db.device.findUnique({ where: { id: deviceId }, select: { settings: true } });
  const settings = deviceSettingsSchema.safeParse(row?.settings ?? {}).data;
  if (settings?.dashboard === undefined) return undefined;
  return {
    cards: settings.dashboard,
    scale: settings.dashboardScale ?? DASHBOARD_SCALE.initial,
  };
}

/**
 * The dashboard a principal sees (DASH-2): a member's own layout, a display's own (#813), or the household's for a
 * member or a display without one.
 *
 * @param db - The database.
 * @param principal - Who is asking: any member or display.
 * @returns Every card, in order and placed, the scale, and whose layout it is.
 * @throws ForbiddenError for a login without a member.
 */
export async function getDashboard(db: Db, principal: Principal): Promise<Dashboard> {
  authorize(principal, "records.read");
  if (principal.kind === "device" || principal.kind === "device-elevated") {
    const own = await displayLayout(db, principal.deviceId);
    return own === undefined
      ? householdDashboard(db)
      : { cards: layoutCards(own.cards), scale: own.scale, source: "display" };
  }
  const row =
    principal.kind === "user" && principal.memberId !== null
      ? await db.memberDashboard.findUnique({ where: { memberId: principal.memberId } })
      : null;
  if (row === null) return householdDashboard(db);
  return {
    cards: layoutCards(storedArrangementSchema.parse(row.cards)),
    scale: storedScaleSchema.parse(row.scale ?? undefined),
    source: "member",
  };
}

/**
 * Keeps a member's own layout (DASH-2) in place of any before it. It's theirs alone, so any member may, and it isn't
 * audited. The cards are kept as written and placed when read, so a layout from a client before the grid (no places)
 * keeps reading as the columns it shows.
 *
 * @param db - The database.
 * @param principal - The signed-in member.
 * @param input - The whole layout; a card it leaves out follows the rest, shown. Without a scale, the stored one stays.
 * @returns Their layout, complete and placed, with its scale.
 * @throws ForbiddenError for a display or a login without a member.
 * Side effects: writes the member's `member_dashboard` row and publishes a `dashboard` notice.
 */
export async function saveDashboard(
  db: Db,
  principal: Principal,
  input: DashboardUpdate,
): Promise<Dashboard> {
  authorize(principal, "records.read");
  const memberId = ownerOf(principal);
  const scale = input.scale === undefined ? {} : { scale: input.scale };
  const row = await db.$transaction(async (tx) => {
    const saved = await tx.memberDashboard.upsert({
      where: { memberId },
      create: { memberId, cards: input.cards, ...scale },
      update: { cards: input.cards, ...scale },
    });
    await publishChange(tx, ["dashboard"], [memberId]);
    return saved;
  });
  return {
    cards: layoutCards(input.cards),
    scale: storedScaleSchema.parse(row.scale ?? undefined),
    source: "member",
  };
}

/**
 * Drops a member's own layout, so they see the household's again (DASH-2). Repeating it changes nothing.
 *
 * @param db - The database.
 * @param principal - The signed-in member.
 * @returns The household's layout and scale.
 * @throws ForbiddenError for a display or a login without a member.
 * Side effects: deletes the member's `member_dashboard` row and publishes a `dashboard` notice.
 */
export async function resetDashboard(db: Db, principal: Principal): Promise<Dashboard> {
  authorize(principal, "records.read");
  const memberId = ownerOf(principal);
  await db.$transaction(async (tx) => {
    await tx.memberDashboard.deleteMany({ where: { memberId } });
    await publishChange(tx, ["dashboard"], [memberId]);
  });
  return householdDashboard(db);
}
