// household.ts: reading and changing the household (SPEC Section 5). There is exactly one once setup has run, and none
// before.

import {
  currencyForLocale,
  householdSettingsReadSchema,
  mergeSettings,
  type Household,
  type HouseholdSettings,
  type HouseholdUpdate,
} from "@app/shared";
import { recordAudit } from "../audit";
import { householdReports } from "../reports/state";
import { addStarterCategories } from "../budget/starters";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { NotFoundError, ValidationFailedError } from "../errors";
import type { Household as HouseholdRow, Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import { feedbackUrl, importReportsUrl } from "../feedback";
import { getPlan, upgradeUrl } from "../plan";
import type { Principal } from "../principal";

/** The settings next-intl formats every request with, and the household's clock for text written outside the app. */
export interface HouseholdIntl {
  readonly locale: string;
  readonly timeZone: string;
  /** 12 or 24 hours, for times in exports, list sync, and push reminders, which no browser formats. */
  readonly timeFormat: "h12" | "h24";
}

// NOTE: the lookups below use findFirst, not findUnique. Prisma batches concurrent findUnique calls into one query with
// an `in` filter, and its boolean filter has no `in`, so two requests arriving together failed with a validation error.

/**
 * Whether setup has created the household.
 *
 * @param db - The database client.
 * @returns True once a household row exists.
 */
export async function householdExists(db: Db): Promise<boolean> {
  return (
    (await db.household.findFirst({ where: { singleton: true }, select: { id: true } })) !== null
  );
}

/**
 * Reads the household.
 *
 * @param db - The database client.
 * @returns The household, or `null` before setup.
 */
export async function getHousehold(db: Db): Promise<Household | null> {
  const row = await db.household.findFirst({ where: { singleton: true } });
  return row === null ? null : toHousehold(row);
}

/**
 * Reads what formatting needs, in one small query.
 *
 * @param db - The database client.
 * @returns The household's locale, time zone, and clock, or English, UTC, and 12 hours before setup.
 */
export async function getHouseholdIntl(db: Db): Promise<HouseholdIntl> {
  const row = await db.household.findFirst({
    where: { singleton: true },
    select: { locale: true, timezone: true, timeFormat: true },
  });
  return row === null
    ? { locale: "en", timeZone: "UTC", timeFormat: "h12" }
    : { locale: row.locale, timeZone: row.timezone, timeFormat: row.timeFormat };
}

/**
 * The household's defaults (`settings`), with the defaults filled in; the defaults alone before setup.
 *
 * @param db - The database.
 * @returns The settings.
 */
export async function getHouseholdSettings(db: Db): Promise<HouseholdSettings> {
  const row = await db.household.findFirst({
    where: { singleton: true },
    select: { settings: true },
  });
  return parseHouseholdSettings(row?.settings ?? {});
}

/**
 * Changes everything Settings → Household shows (SET-2). Keys other modules keep in the settings blob survive: only
 * the fields of `householdSettingsSchema` are replaced. Changing the time zone moves no event: each keeps its own
 * instants and `tzid`, so what was at 10:00 in London stays at 10:00 in London.
 *
 * @param db - The database.
 * @param principal - Who is changing it; admins only.
 * @param input - The new values.
 * @returns The household as it now is.
 * @throws ForbiddenError for anyone but an admin; NotFoundError before setup.
 * Side effects: updates the row, records `household.update` in the audit log, and publishes a `household` notice, with
 * `dashboard` when the household's dashboard arrangement is sent; the first time the budget is turned on, stores its
 * currency and makes the starter `budget_category` rows, with a `budget` notice.
 */
export async function updateHousehold(
  db: Db,
  principal: Principal,
  input: HouseholdUpdate,
): Promise<Household> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    // Locked, so two admins saving at once merge one after the other rather than the second undoing the first.
    await tx.$queryRaw`SELECT "id" FROM "household" WHERE "singleton" FOR UPDATE`;
    const current = await tx.household.findFirst({ where: { singleton: true } });
    if (current === null) throw new NotFoundError("Lantern isn't set up yet.");
    const kept =
      typeof current.settings === "object" &&
      current.settings !== null &&
      !Array.isArray(current.settings)
        ? current.settings
        : {};
    // Only what was sent replaces what's stored (#1351); the result is checked whole, as the body alone can't be.
    const settings = mergeSettings(kept, input.settings);
    // The budget's currency is fixed the first time it's turned on (BUD-2): stored amounts are minor units of it, so it
    // mustn't follow a later change of locale by itself. The starter categories come then too, unless the household
    // has categories already.
    const startedBudget = settings.budget === true && settings.budgetCurrency === undefined;
    if (startedBudget) {
      settings.budgetCurrency = currencyForLocale(input.locale);
      if ((await tx.budgetCategory.count()) === 0) await addStarterCategories(tx);
    }
    const merged = parseHouseholdSettings(settings);
    if (merged.gridEnd <= merged.gridStart) {
      throw new ValidationFailedError("The calendar must end after it starts.", "invalid_grid");
    }
    if (merged.weather && input.location === null) {
      throw new ValidationFailedError(
        "Weather needs the household's location.",
        "weather_needs_location",
      );
    }
    const row = await tx.household.update({
      where: { id: current.id },
      data: {
        name: input.name,
        timezone: input.timezone,
        locale: input.locale,
        timeFormat: input.timeFormat,
        weekStart: input.weekStart,
        units: input.units,
        locationLabel: input.location?.label ?? null,
        lat: input.location?.lat ?? null,
        lon: input.location?.lon ?? null,
        settings: settings as Prisma.InputJsonObject,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "household.update",
      entity: "household",
      entityId: row.id,
      diff: input,
    });
    await publishChange(
      tx,
      [
        "household",
        ...(input.settings.dashboard === undefined ? [] : (["dashboard"] as const)),
        ...(startedBudget ? (["budget"] as const) : []),
      ],
      [row.id],
    );
    return toHousehold(row);
  });
}

/**
 * The settings blob as the schema reads it, field by field: a field that doesn't read (a value a later version
 * wrote, after a rollback) is its default, and the others are kept; a blob that isn't an object, or none, is the
 * defaults. One unreadable field reset every setting before (#1351).
 *
 * @param json - The stored value.
 * @returns The settings.
 */
export function parseHouseholdSettings(json: unknown): HouseholdSettings {
  const blob = typeof json === "object" && json !== null && !Array.isArray(json) ? json : {};
  return householdSettingsReadSchema.parse(blob);
}

/**
 * The household as the API returns it.
 *
 * @param row - The database row.
 * @returns The household, with the location folded into one nullable object, the instance's plan and upgrade
 *   address (HOST-1), its feedback form (FB-4), whether to ask about recipe imports (FB-5), and its reports setting
 *   (TEL-1), from its environment and its row.
 */
export function toHousehold(row: HouseholdRow): Household {
  return {
    id: row.id,
    name: row.name,
    timezone: row.timezone,
    locale: row.locale,
    timeFormat: row.timeFormat,
    weekStart: row.weekStart,
    units: row.units,
    location:
      row.locationLabel === null || row.lat === null || row.lon === null
        ? null
        : { label: row.locationLabel, lat: row.lat, lon: row.lon },
    settings: parseHouseholdSettings(row.settings),
    plan: getPlan(),
    upgradeUrl: upgradeUrl(),
    feedbackUrl: feedbackUrl(),
    importReports: importReportsUrl() !== null,
    reports: householdReports(row),
  };
}
