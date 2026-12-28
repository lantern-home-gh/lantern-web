// household.tsx: Settings → Household: everything the setup wizard asked, editable afterwards (the location by place
// search, as in the wizard), and the household's switches and defaults.

// The weather, recipe import, link preview, budget, points, and celebration sound switches, the calendar's hours, the
// default theme, and how long a PIN unlocks a display. Admins only.

"use client";

import {
  HOLIDAY_MODES,
  HOUSEHOLD_THEMES,
  Temporal,
  currencyForLocale,
  apiFetch,
  DASHBOARD_CARDS,
  type DashboardCard,
  isLocale,
  placesResponseSchema,
  type Household,
  type HouseholdSettings,
  type MeResponse,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { timeZoneOptions } from "@/app/setup/defaults";
import { AccentPicker } from "@/components/accent-picker";
import { HOUSEHOLD_PREVIEW_WIDTH } from "@/components/layout-preview";
import { LayoutSettings } from "@/components/layout-settings";
import { PlaceSearch } from "@/components/place-search";
import { SegmentedControl } from "@/components/segmented-control";
import { SelectField } from "@/components/select-field";
import { ThemePicker } from "@/components/theme-picker";
import { seasonPreview } from "@/theme/theme";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useDemoMode } from "@/lib/demo-mode";
import { useUpdateHousehold } from "@/lib/household-writes";
import { useAiStatus, useHousehold } from "@/lib/queries";
import { usePlanOffers } from "@/lib/plan";
import { PlanOff } from "../plan-off";
import { appPath } from "../../router";
import { failureOf, type Failure } from "../family/dialogs";
import { useLayoutLabels } from "../home/layout-labels";
import { ScreenTitle } from "../screen-title";
import { RecipeBoxSection } from "./recipe-box-section";
import { ReportsSection } from "./reports-section";

/** The minutes a PIN unlock may last, as the form offers them. */
const ELEVATION_CHOICES = [1, 2, 5, 10, 15, 30, 60] as const;
const WEEK_STARTS = ["1", "6", "0"] as const;

/** The Household screen. */
export function HouseholdScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.household");
  const settings = useTranslations("app.settings");
  const household = useHousehold();
  return (
    <section className="flex flex-col gap-6">
      <ScreenTitle
        title={t("title")}
        backTo={appPath("more", "settings")}
        backLabel={settings("back")}
      />
      {me.member?.role !== "admin" ? (
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      ) : (
        household.data !== undefined && (
          <>
            <HouseholdForm key={household.data.id} household={household.data} />
            {/* Saved as it's switched, apart from the form (TEL-1). */}
            <ReportsSection household={household.data} />
            {/* Its own form: a box's import is started apart from saving the household. */}
            <RecipeBoxSection />
          </>
        )
      )}
    </section>
  );
}

/** Every card: the household's layout shows on members' Homes in the app, This month included, and on displays. */
const HOUSEHOLD_CARDS: ReadonlySet<DashboardCard> = new Set(DASHBOARD_CARDS);

/** The household's layout is previewed at a wide app's Home (#1801). */
const HOUSEHOLD_FRAME = { width: HOUSEHOLD_PREVIEW_WIDTH, portrait: false, known: true } as const;

/** The form, seeded from the household as it is. */
function HouseholdForm({ household }: { readonly household: Household }) {
  const t = useTranslations("app.household");
  const layout = useLayoutLabels();
  const places = useTranslations("places");
  const themeNames = useTranslations("app.themeNames");
  const [name, setName] = useState(household.name);
  const [timezone, setTimezone] = useState(household.timezone);
  const [locale, setLocale] = useState(household.locale);
  const [timeFormat, setTimeFormat] = useState(household.timeFormat);
  const [weekStart, setWeekStart] = useState(String(household.weekStart));
  const [units, setUnits] = useState(household.units);
  const [defaults, setDefaults] = useState<HouseholdSettings>(household.settings);
  const [place, setPlace] = useState({
    label: household.location?.label ?? "",
    lat: household.location === null ? "" : String(household.location.lat),
    lon: household.location === null ? "" : String(household.location.lon),
  });
  const [placeError, setPlaceError] = useState(false);
  const weatherId = useId();
  const recipeImportId = useId();
  const importCorrectionsId = useId();
  const linkPreviewsId = useId();
  const demo = useDemoMode();
  const preferencesId = useId();
  // The preferences only matter to AI meal ideas, so they show only while AI is on (AI-1).
  const aiOn = useAiStatus(true).data?.enabled === true;
  const pointsId = useId();
  const budgetId = useId();
  const budgetPlanned = usePlanOffers("budget");
  const soundId = useId();
  const [nameError, setNameError] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saved, setSaved] = useState(false);
  const update = useUpdateHousehold();

  // Hour labels in the clock the form has chosen, so "From 7" reads as "7 AM" or "07"; in the locale typed once it's a
  // whole tag, and the saved one while it's half typed ("en-"), which Intl throws on and which crashed the page (#1337).
  const labelLocale = isLocale(locale.trim()) ? locale.trim() : household.locale;
  const hourLabel = (hour: number) =>
    hour === 24
      ? t("midnight")
      : Temporal.PlainTime.from({ hour }).toLocaleString(labelLocale, {
          hour: "numeric",
          hourCycle: timeFormat === "h12" ? "h12" : "h23",
        });

  async function save() {
    const trimmed = name.trim();
    setNameError(trimmed === "");
    const location = locationOf(place);
    setPlaceError(location === undefined);
    if (trimmed === "" || location === undefined) return;
    setFailure(null);
    setSaved(false);
    try {
      await update.mutateAsync({
        name: trimmed,
        timezone,
        locale: locale.trim(),
        timeFormat,
        weekStart: Number(weekStart),
        units,
        location,
        // Weather needs a location (CAL-3), so clearing the location turns it off.
        settings: { ...defaults, weather: defaults.weather && location !== null },
      });
      setSaved(true);
    } catch (error) {
      setFailure(failureOf(error));
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          <TextField
            label={t("name")}
            value={name}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
            }}
            error={nameError ? t("nameError") : undefined}
          />
          <SelectField
            label={t("timezone")}
            description={t("timezoneHelp")}
            value={timezone}
            options={timeZoneOptions(timezone).map((zone) => ({
              value: zone,
              label: zone.replaceAll("_", " "),
            }))}
            onValueChange={setTimezone}
          />
          <TextField
            label={t("locale")}
            description={t("localeHelp")}
            value={locale}
            autoComplete="off"
            onChange={(event) => {
              setLocale(event.target.value);
            }}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Labelled label={t("timeFormat")}>
              <SegmentedControl
                label={t("timeFormat")}
                value={timeFormat}
                options={[
                  { value: "h12", label: t("timeFormats.h12") },
                  { value: "h24", label: t("timeFormats.h24") },
                ]}
                onValueChange={setTimeFormat}
              />
            </Labelled>
            <Labelled label={t("weekStart")}>
              <SegmentedControl
                label={t("weekStart")}
                value={
                  WEEK_STARTS.includes(weekStart as (typeof WEEK_STARTS)[number]) ? weekStart : "0"
                }
                options={[
                  { value: "1", label: t("weekdays.monday") },
                  { value: "6", label: t("weekdays.saturday") },
                  { value: "0", label: t("weekdays.sunday") },
                ]}
                onValueChange={setWeekStart}
              />
            </Labelled>
            <Labelled label={t("units")}>
              <SegmentedControl
                label={t("units")}
                value={units}
                options={[
                  { value: "metric", label: t("unitOptions.metric") },
                  { value: "imperial", label: t("unitOptions.imperial") },
                ]}
                onValueChange={setUnits}
              />
            </Labelled>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <FieldSet>
            <FieldLegend>{t("location")}</FieldLegend>
            <FieldDescription>{t("locationHelp")}</FieldDescription>
            <PlaceSearch
              search={(query) =>
                apiFetch(placesResponseSchema, "/places", { query: { query } }).then(
                  (response) => response.places,
                )
              }
              onPick={(picked) => {
                setPlace({ label: picked.label, lat: String(picked.lat), lon: String(picked.lon) });
              }}
              labels={{
                query: places("query"),
                hint: places("hint"),
                search: places("search"),
                searching: places("searching"),
                results: places("results"),
                empty: places("empty"),
                unavailable: places("unavailable"),
              }}
            />
            <TextField
              label={t("place")}
              value={place.label}
              autoComplete="off"
              onChange={(event) => {
                setPlace({ ...place, label: event.target.value });
              }}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t("lat")}
                inputMode="decimal"
                value={place.lat}
                autoComplete="off"
                error={placeError ? t("coordinates") : undefined}
                onChange={(event) => {
                  setPlace({ ...place, lat: event.target.value });
                }}
              />
              <TextField
                label={t("lon")}
                inputMode="decimal"
                value={place.lon}
                autoComplete="off"
                onChange={(event) => {
                  setPlace({ ...place, lon: event.target.value });
                }}
              />
            </div>
            {place.label.trim() !== "" && (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={() => {
                  setPlace({ label: "", lat: "", lon: "" });
                }}
              >
                {t("clearLocation")}
              </Button>
            )}
            <div className="flex min-h-8 items-center justify-between gap-4">
              <div className="flex flex-col">
                <span id={weatherId} className="text-body">
                  {t("weather")}
                </span>
                <span className="text-caption text-text-muted">{t("weatherHint")}</span>
              </div>
              <Switch
                aria-labelledby={weatherId}
                checked={defaults.weather && place.label.trim() !== ""}
                disabled={place.label.trim() === ""}
                onCheckedChange={(weather) => {
                  setDefaults({ ...defaults, weather });
                }}
              />
            </div>
          </FieldSet>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {/* Off until an admin turns it on: an import fetches the pasted page and its image (SPEC Section 9). */}
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={recipeImportId} className="text-body">
                {t("recipeImport")}
              </span>
              <span className="text-caption text-text-muted">{t("recipeImportHint")}</span>
            </div>
            <Switch
              aria-labelledby={recipeImportId}
              checked={defaults.recipeImport}
              onCheckedChange={(recipeImport) => {
                setDefaults({ ...defaults, recipeImport });
              }}
            />
          </div>
          {/* FB-5: off until an admin turns it on, and only where the install takes reports (APP_IMPORT_REPORTS_URL). */}
          {household.importReports === true && (
            <div className="flex min-h-8 items-center justify-between gap-4">
              <div className="flex flex-col">
                <span id={importCorrectionsId} className="text-body">
                  {t("importCorrections")}
                </span>
                <span className="text-caption text-text-muted">{t("importCorrectionsHint")}</span>
              </div>
              <Switch
                aria-labelledby={importCorrectionsId}
                checked={defaults.importCorrections}
                onCheckedChange={(importCorrections) => {
                  setDefaults({ ...defaults, importCorrections });
                }}
              />
            </div>
          )}
          {/* LST-13: off until an admin turns it on, since a preview fetches the page someone pasted (SPEC Section 9).
              The demo's server fetches nothing. */}
          {!demo && (
            <div className="flex min-h-8 items-center justify-between gap-4">
              <div className="flex flex-col">
                <span id={linkPreviewsId} className="text-body">
                  {t("linkPreviews")}
                </span>
                <span className="text-caption text-text-muted">{t("linkPreviewsHint")}</span>
              </div>
              <Switch
                aria-labelledby={linkPreviewsId}
                checked={defaults.linkPreviews}
                onCheckedChange={(linkPreviews) => {
                  setDefaults({ ...defaults, linkPreviews });
                }}
              />
            </div>
          )}
          {/* MEAL-7: how long a favourite goes unplanned before the meal editor suggests it. */}
          <SelectField
            label={t("mealSuggestionWeeks")}
            description={t("mealSuggestionWeeksHint")}
            value={String(defaults.mealSuggestionWeeks)}
            options={[1, 2, 3, 4, 6, 8, 12].map((weeks) => ({
              value: String(weeks),
              label: t("weeks", { weeks }),
            }))}
            onValueChange={(weeks) => {
              setDefaults({ ...defaults, mealSuggestionWeeks: Number(weeks) });
            }}
          />
          {aiOn && (
            <Field>
              <FieldLabel htmlFor={preferencesId}>{t("mealPreferences")}</FieldLabel>
              <Textarea
                id={preferencesId}
                rows={3}
                maxLength={1000}
                value={defaults.mealPreferences}
                aria-describedby={`${preferencesId}-description`}
                onChange={(event) => {
                  setDefaults({ ...defaults, mealPreferences: event.target.value });
                }}
              />
              <FieldDescription id={`${preferencesId}-description`}>
                {t("mealPreferencesHint")}
              </FieldDescription>
            </Field>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {/* Off until an admin turns it on; adults and admins keep their own budgets, never on a display (BUD-1).
              A plan without it says so instead (HOST-1). */}
          {!budgetPlanned && <PlanOff feature="budget" />}
          {budgetPlanned && (
            <div className="flex min-h-8 items-center justify-between gap-4">
              <div className="flex flex-col">
                <span id={budgetId} className="text-body">
                  {t("budget")}
                </span>
                <span className="text-caption text-text-muted">{t("budgetHint")}</span>
              </div>
              <Switch
                aria-labelledby={budgetId}
                checked={defaults.budget}
                onCheckedChange={(budget) => {
                  setDefaults({ ...defaults, budget });
                }}
              />
            </div>
          )}
          {/* The currency starts as the household's region's; it labels amounts and never converts them (BUD-2). */}
          {defaults.budget && budgetPlanned && (
            <SelectField
              label={t("budgetCurrency")}
              description={t("budgetCurrencyHint")}
              value={defaults.budgetCurrency ?? currencyForLocale(labelLocale)}
              options={currencyOptions(labelLocale)}
              onValueChange={(budgetCurrency) => {
                setDefaults({ ...defaults, budgetCurrency });
              }}
            />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          {/* On by default; off, chores earn nothing and the stars hide, the ledger kept for later (RWD-8). */}
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={pointsId} className="text-body">
                {t("points")}
              </span>
              <span className="text-caption text-text-muted">{t("pointsHint")}</span>
            </div>
            <Switch
              aria-labelledby={pointsId}
              checked={defaults.points}
              onCheckedChange={(points) => {
                setDefaults({ ...defaults, points });
              }}
            />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          {/* Off by default; never during a display's night hours (THM-2). */}
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={soundId} className="text-body">
                {t("celebrationSound")}
              </span>
              <span className="text-caption text-text-muted">{t("celebrationSoundHint")}</span>
            </div>
            <Switch
              aria-labelledby={soundId}
              checked={defaults.celebrationSound}
              onCheckedChange={(celebrationSound) => {
                setDefaults({ ...defaults, celebrationSound });
              }}
            />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          {/* Off by default and kept to no dates, since holidays differ between households (THM-5). */}
          <SelectField
            label={t("holidayMode")}
            description={t("holidayModeHint")}
            value={defaults.holidayMode}
            options={HOLIDAY_MODES.map((mode) => ({
              value: mode,
              label: t(`holidayModes.${mode}`),
            }))}
            onValueChange={(holidayMode) => {
              setDefaults({ ...defaults, holidayMode });
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          {/* What displays show on Home, and members who haven't arranged their own (DASH-2). */}
          <FieldSet>
            <FieldLegend>{t("dashboard")}</FieldLegend>
            <FieldDescription>{t("dashboardHelp")}</FieldDescription>
            {/* Laid out on a wide Home's grid, as members see it on a computer (#1801); displays show it too. */}
            <LayoutSettings
              value={{ cards: defaults.dashboard, scale: defaults.dashboardScale }}
              onChange={({ cards: dashboard, scale: dashboardScale }) => {
                setDefaults({ ...defaults, dashboard, dashboardScale });
              }}
              cards={HOUSEHOLD_CARDS}
              frame={HOUSEHOLD_FRAME}
              nameOf={layout.nameOf}
              labels={layout.labels}
            />
          </FieldSet>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <FieldSet>
            <FieldLegend>{t("grid")}</FieldLegend>
            <FieldDescription>{t("gridHelp")}</FieldDescription>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={t("gridStart")}
                value={String(defaults.gridStart)}
                options={Array.from({ length: 24 }, (_, hour) => ({
                  value: String(hour),
                  label: hourLabel(hour),
                }))}
                onValueChange={(value) => {
                  const gridStart = Number(value);
                  setDefaults({
                    ...defaults,
                    gridStart,
                    gridEnd: Math.max(defaults.gridEnd, gridStart + 1),
                  });
                }}
              />
              <SelectField
                label={t("gridEnd")}
                value={String(defaults.gridEnd)}
                options={Array.from({ length: 24 - defaults.gridStart }, (_, index) => {
                  const hour = defaults.gridStart + index + 1;
                  return { value: String(hour), label: hourLabel(hour) };
                })}
                onValueChange={(value) => {
                  setDefaults({ ...defaults, gridEnd: Number(value) });
                }}
              />
            </div>
          </FieldSet>
          <Labelled label={t("theme")} hint={t("themeHelp")}>
            <ThemePicker
              label={t("theme")}
              value={defaults.theme}
              options={HOUSEHOLD_THEMES.map((value) =>
                value === "auto"
                  ? { value, label: t("themes.auto"), theme: null }
                  : {
                      value,
                      label: themeNames(value),
                      theme: value === "seasonal" ? seasonPreview() : value,
                    },
              )}
              onValueChange={(theme) => {
                setDefaults({ ...defaults, theme });
              }}
            />
          </Labelled>
          <AccentPicker
            label={t("accent")}
            value={defaults.accent}
            onValueChange={(accent) => {
              setDefaults({ ...defaults, accent });
            }}
            accentName={(accent) => t(`accents.${accent}`)}
          />
          <SelectField
            label={t("elevation")}
            value={String(defaults.elevationMinutes)}
            options={(ELEVATION_CHOICES.includes(
              defaults.elevationMinutes as (typeof ELEVATION_CHOICES)[number],
            )
              ? ELEVATION_CHOICES
              : [...ELEVATION_CHOICES, defaults.elevationMinutes].sort((a, b) => a - b)
            ).map((minutes) => ({
              value: String(minutes),
              label: t("minutes", { count: minutes }),
            }))}
            onValueChange={(value) => {
              setDefaults({ ...defaults, elevationMinutes: Number(value) });
            }}
          />
        </CardContent>
      </Card>
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t(`failures.${failure === "unavailable" ? "unavailable" : "invalid"}`)}
        </p>
      )}
      <div className="flex items-center gap-4">
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? t("saving") : t("save")}
        </Button>
        <p role="status" className="text-body text-text-muted">
          {saved ? t("saved") : ""}
        </p>
      </div>
    </form>
  );
}

/**
 * The location the form holds, as the API wants it.
 *
 * @param place - The three fields.
 * @param place.label - The place's name; empty means no location.
 * @param place.lat - The latitude as typed.
 * @param place.lon - The longitude as typed.
 * @returns `null` with no place; `undefined` when the coordinates don't read as a place on Earth.
 */
function locationOf(place: {
  readonly label: string;
  readonly lat: string;
  readonly lon: string;
}): { label: string; lat: number; lon: number } | null | undefined {
  const label = place.label.trim();
  if (label === "") return null;
  if (place.lat.trim() === "" || place.lon.trim() === "") return undefined;
  const lat = Number(place.lat);
  const lon = Number(place.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { label, lat, lon };
}

/** A labelled control that isn't a form field of its own. */
function Labelled({
  label,
  hint,
  children,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span aria-hidden className="text-sm font-medium">
        {label}
      </span>
      {hint !== undefined && <p className="text-caption text-text-muted">{hint}</p>}
      {children}
    </div>
  );
}

/**
 * Every currency Intl knows, by name in the household's language, for the budget's currency (BUD-2).
 *
 * @param locale - The locale to name them in.
 * @returns The options, by name.
 */
function currencyOptions(locale: string): { value: string; label: string }[] {
  const names = new Intl.DisplayNames(locale, { type: "currency" });
  return Intl.supportedValuesOf("currency")
    .map((code) => ({ value: code, label: `${names.of(code) ?? code} (${code})` }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}
