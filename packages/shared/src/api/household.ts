// household.ts: the household on the wire (SPEC Section 5).

// The settings every client needs to format dates and times, the defaults it draws (calendar hours, theme and accent,
// PIN unlock), the location weather uses, and the body that changes them.

import * as z from "zod";
import { lenientShape, writableObject } from "./settings-shapes";
import { ACCENTS, THEME_CHOICES } from "../design-tokens";
import { localeSchema, timeZoneSchema } from "../intl";
import { currencyCodeSchema } from "../budget/currency";
import {
  DASHBOARD_SCALE,
  dashboardArrangementSchema,
  dashboardScaleSchema,
  storedArrangementSchema,
} from "./dashboard";
import { planSchema } from "../plan";

export const householdLocationSchema = z.object({
  label: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

/**
 * The theme every device starts from (THM-1, THM-4); `auto` follows the device's own setting, and `seasonal` the
 * season at the household's location.
 */
export const HOUSEHOLD_THEMES = ["auto", "seasonal", ...THEME_CHOICES] as const;

/**
 * The household's defaults, stored as JSON with a default for every field so an older row still parses. Other
 * modules may keep their own keys in the same blob; a settings update leaves those alone.
 */
/**
 * Holiday mode's choices (THM-5): off, or a holiday whose decorations show. Each holiday added later is one more.
 * `winter` is snow, and a sleigh flying by now and then.
 */
export const HOLIDAY_MODES = ["off", "winter"] as const;

export type HolidayMode = (typeof HOLIDAY_MODES)[number];

/** A holiday whose decorations show: every choice but off. */
export type Holiday = Exclude<HolidayMode, "off">;

export const householdSettingsSchema = z.object({
  /** How long a PIN unlocks a display (DSP-4). */
  elevationMinutes: z.int().min(1).max(60).default(2),
  /** The first hour the day and week grids show (the earlier hours are a scroll away). */
  gridStart: z.int().min(0).max(23).default(7),
  /** The hour the grids end on; 24 is midnight. */
  gridEnd: z.int().min(1).max(24).default(21),
  theme: z.enum(HOUSEHOLD_THEMES).default("auto"),
  /** The household's accent: primary buttons, links, focus, and today's date (THM-1, SPEC 8.12). */
  accent: z.enum(ACCENTS).default("teal"),
  /**
   * Whether the worker fetches Open-Meteo's forecast for the household location (CAL-3). Off until an admin turns it
   * on (SPEC Section 9); it needs a location.
   */
  weather: z.boolean().default(false),
  /**
   * Whether members may add recipes by pasting a link (MEAL-3), which fetches that page and its one image. Off until
   * an admin turns it on (SPEC Section 9), like the weather; a stored blob without the key reads as off.
   */
  recipeImport: z.boolean().default(false),
  /**
   * Whether the server fetches the pages that list comments link to, for their previews (LST-13). Off until an admin
   * turns it on (SPEC Section 9), like recipe import.
   */
  linkPreviews: z.boolean().default(false),
  /**
   * Help improve recipe import (FB-5): while on, the server sends Lantern Home every correction someone makes to an
   * import from a link, without asking. Off until an admin turns it on; off, the editor asks after the save.
   */
  importCorrections: z.boolean().default(false),
  /**
   * Whether chores earn points (RWD-8): on by default. Off, completions credit nothing and the stars, balances, and
   * bonuses hide; the ledger keeps what it has, shown again when it's back on.
   */
  points: z.boolean().default(true),
  /** Whether a celebration plays a short chime (THM-2): off by default, and silent during a display's night hours. */
  celebrationSound: z.boolean().default(false),
  /**
   * Holiday mode (THM-5): which holiday's decorations show on displays and on Home in the app, or none. Off by default
   * and chosen by an admin, following no dates, since holidays differ between households. One this code doesn't know
   * (after a rollback) reads as off.
   */
  holidayMode: z.enum(HOLIDAY_MODES).default("off"),
  /**
   * How many weeks a favourite must go unplanned and unmade to be suggested as not had lately (MEAL-7); 3 by default.
   */
  mealSuggestionWeeks: z.int().min(1).max(12).default(3),
  /**
   * The household's food preferences, in its own words, which AI meal ideas follow (MEAL-7, AI-5): sent to the AI
   * provider with each request for ideas, and only then. Empty by default.
   */
  mealPreferences: z.string().trim().max(1000).default(""),
  /**
   * Whether the budget is on (BUD-1): off until an admin turns it on. While it's off, no screen shows it and its routes
   * answer 409 `budget_off`; its rows stay, shown again when it's back on.
   */
  budget: z.boolean().default(false),
  /**
   * The budget's one currency (BUD-2), an ISO 4217 code. Unset until the budget is first turned on, when the server
   * stores the one the locale's region uses (`currencyForLocale`), so a later change of locale never changes what the
   * stored minor units mean.
   */
  budgetCurrency: currencyCodeSchema.optional(),
  /** How full the data disk may be, in percent, before admins see a warning (PHO-6; Settings → Storage). */
  storageWarningPercent: z.int().min(50).max(99).default(90),
  /**
   * The household's dashboard layout (DASH-2), which displays and members without their own show; none is the default.
   * Read through `layoutCards`; one this code can't read leaves the other settings readable.
   */
  dashboard: storedArrangementSchema,
  /** The household's layout's scale (DASH-2, #1798), 75% to 150% in steps of 5, 100% by default. */
  dashboardScale: dashboardScaleSchema.default(DASHBOARD_SCALE.initial),
});

/** The household's settings as read: a field that doesn't read is its default, the others kept. */
export const householdSettingsReadSchema = z.object(lenientShape(householdSettingsSchema.shape));

/**
 * Where Lantern Home's privacy policy says what usage and error reports carry (TEL-1), linked from the setup step,
 * Settings, and the one-time notice.
 */
export const REPORTS_PRIVACY_URL = "https://lanternhome.org/privacy/#usage-and-error-reports";

/**
 * The household's usage and error reports setting as the screens read it (TEL-1, SPEC Section 6.21).
 *
 * - `available`: the install sends reports somewhere (`APP_TELEMETRY_URL` set); otherwise the setting is hidden.
 * - `alwaysOn`: the free plan, which always sends and needs no answer.
 * - `on`: whether reports are sent once answered: the choice, or true on the free plan.
 * - `answered`: an admin has chosen, in setup, the one-time notice, or Settings; always true on the free plan.
 */
export const householdReportsSchema = z.object({
  available: z.boolean(),
  alwaysOn: z.boolean(),
  on: z.boolean(),
  answered: z.boolean(),
});

/** How the setup wizard offers the setting: not at all, as a choice, or as always on (the free plan). */
export const REPORTS_STEPS = ["hidden", "ask", "always"] as const;

/** How the setup wizard offers the setting. */
export type ReportsStep = (typeof REPORTS_STEPS)[number];

/**
 * Whether the household sends reports now, as `/household` says: somewhere to send, and the free plan or an admin's
 * yes. The browser collects nothing otherwise (`reportsActive` on the server says the same).
 *
 * @param reports - `/household`'s `reports`, absent from a server from before TEL-1.
 * @returns True while reports are sent.
 */
export function reportsSending(reports: HouseholdReports | undefined): boolean {
  return reports !== undefined && reports.available && reports.answered && reports.on;
}

/** Body of PUT /settings/reports: send usage and error reports, or not. */
export const reportsSettingSchema = z.object({ on: z.boolean() });

export const householdSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  timezone: timeZoneSchema,
  locale: localeSchema,
  timeFormat: z.enum(["h12", "h24"]),
  weekStart: z.int().min(0).max(6),
  units: z.enum(["metric", "imperial"]),
  location: householdLocationSchema.nullable(),
  settings: householdSettingsReadSchema,
  /**
   * The household's hosted plan (HOST-1): `self` for a self-hosted install. A household cached before plans read as
   * `self`, so an older cache never hides anything.
   */
  plan: planSchema.default("self"),
  /** Where a hosted household upgrades to Full, for the notices on what its plan leaves out; null when unset. */
  upgradeUrl: z.string().nullable().default(null),
  /**
   * The feedback form More → Report a bug opens (FB-4, `APP_FEEDBACK_URL`); null when an install hides it. Absent from a
   * server from before FB-4 (or a household cached from one), which couldn't have hidden it, so the screens use
   * {@link DEFAULT_FEEDBACK_URL}, as the server's own default does: the phone app is often newer than its server
   * (#1777). Not defaulted here, so absent and hidden stay apart.
   */
  feedbackUrl: z.string().nullable().optional(),
  /**
   * The usage and error reports setting (TEL-1). Absent from a server from before TEL-1, or a household cached from
   * one, which the screens read as not available.
   */
  reports: householdReportsSchema.optional(),
  /**
   * Whether the editor asks how a recipe import went (FB-5): false while `APP_IMPORT_REPORTS_URL` is empty. Absent from
   * a server from before FB-5, which has nowhere to send a report, so the screens read it as false.
   */
  importReports: z.boolean().optional(),
});

/** The Lantern Home feedback form: the server's while `APP_FEEDBACK_URL` is unset, and a server's from before FB-4. */
export const DEFAULT_FEEDBACK_URL = "https://my.lanternhome.app/feedback";

/** Body of PUT /settings: everything Settings → Household shows; its settings only as far as the client knows them. */
export const householdUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    timezone: timeZoneSchema,
    locale: localeSchema,
    timeFormat: z.enum(["h12", "h24"]),
    weekStart: z.int().min(0).max(6),
    units: z.enum(["metric", "imperial"]),
    /** Where the household is, for weather; `null` clears it. */
    location: householdLocationSchema.nullable(),
    // Only the fields sent: one an older client doesn't know keeps its stored value rather than its default (#1351).
    // The server checks the merged settings, the calendar's hours and the weather's location included.
    settings: writableObject(
      householdSettingsSchema.extend({
        /** The household's dashboard arrangement; left out, the stored one stays. */
        dashboard: dashboardArrangementSchema,
      }),
    ),
  })
  .refine(
    ({ settings }) =>
      settings.gridEnd == null ||
      settings.gridStart == null ||
      settings.gridEnd > settings.gridStart,
    { message: "The calendar must end after it starts", path: ["settings", "gridEnd"] },
  )
  .refine((body) => !body.settings.weather || body.location !== null, {
    message: "Weather needs the household's location",
    path: ["settings", "weather"],
  });

export type Household = z.infer<typeof householdSchema>;
export type HouseholdSettings = z.infer<typeof householdSettingsSchema>;
export type HouseholdLocation = z.infer<typeof householdLocationSchema>;
export type HouseholdTheme = (typeof HOUSEHOLD_THEMES)[number];
export type HouseholdUpdate = z.infer<typeof householdUpdateSchema>;
export type HouseholdUpdateBody = z.input<typeof householdUpdateSchema>;
export type HouseholdReports = z.infer<typeof householdReportsSchema>;
export type ReportsSetting = z.infer<typeof reportsSettingSchema>;
