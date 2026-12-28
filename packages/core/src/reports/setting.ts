// setting.ts: an admin's choice of Send usage and error reports, which the free plan can't turn off.

// TEL-1 (#1872, SPEC Section 6.21). The choice is stored with when it was made, so a household set up before TEL-1
// sends nothing until an admin answers (state.ts).
import { NOT_IN_PLAN, nowInstant, type Household, type Plan } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { ForbiddenError, NotFoundError } from "../errors";
import { toHousehold } from "../household/household";
import { authorize } from "../permissions";
import { getPlan } from "../plan";
import { emptyOutbox } from "./outbox";
import type { Principal } from "../principal";

/**
 * An admin's choice, from the one-time notice or Settings: stored with when it was made, so reports start (or stop)
 * from now. The free plan refuses turning them off, and keeps an on.
 *
 * @param db - The database.
 * @param principal - An admin (`settings.manage`).
 * @param on - Send reports, or not.
 * @param plan - The instance's plan; `getPlan()` by default.
 * @returns The household as it now is.
 * @throws ForbiddenError for anyone but an admin, or `not_in_plan` for turning them off on the free plan;
 *   NotFoundError before setup.
 * Side effects: writes `household.reports_on` and `reports_answered_at`; audits `household.reports`; publishes a
 *   `household` notice.
 */
export async function setReports(
  db: Db,
  principal: Principal,
  on: boolean,
  plan: Plan = getPlan(),
): Promise<Household> {
  authorize(principal, "settings.manage");
  if (plan === "free" && !on) {
    throw new ForbiddenError(
      "On Lantern Free, usage and error reports are always sent. They can be turned off with Lantern Full.",
      NOT_IN_PLAN,
    );
  }
  return db.$transaction(async (tx) => {
    const household = await tx.household.findFirst({
      where: { singleton: true },
      select: { id: true },
    });
    if (household === null) throw new NotFoundError("There is no household yet.");
    const row = await tx.household.update({
      where: { id: household.id },
      data: { reportsOn: on, reportsAnsweredAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "household.reports",
      entity: "household",
      entityId: household.id,
      diff: { on },
    });
    // Turned off, the reports still waiting go too (TEL-1): none leaves after the answer.
    if (!on) await emptyOutbox(tx);
    await publishChange(tx, ["household"], [household.id]);
    return toHousehold(row);
  });
}
