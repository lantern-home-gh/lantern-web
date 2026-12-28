// device-form.tsx: one display's settings: its name, orientation, the view it opens on and its Home's cards, text
// size, the members it shows, whether anyone touches it, its screensaver, and what it may do without a PIN.

// Used by Settings → Displays in the app and by the display's own settings sheet once an admin has entered a PIN.

"use client";

import {
  CALENDAR_VIEWS,
  CHORES_VIEWS,
  DASHBOARD_CARDS,
  DASHBOARD_SCALE,
  DISPLAY_THEMES,
  FONT_SCALES,
  layoutCards,
  type CalendarView,
  type DashboardCard,
  type DashboardEntry,
  type Device,
  type DisplayTheme,
  type FontScale,
  type Member,
  type Orientation,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { displayFrame } from "@/components/layout-preview";
import { LayoutSettings } from "@/components/layout-settings";
import { MemberPicker } from "@/components/member-picker";
import { ScreensaverFields } from "@/components/photos/screensaver-fields";
import { SegmentedControl } from "@/components/segmented-control";
import { SelectField } from "@/components/select-field";
import { ThemePicker } from "@/components/theme-picker";
import { seasonPreview } from "@/theme/theme";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { HOME_TABS } from "@/app/display/router";
import { useAlbums, useHousehold } from "@/lib/queries";
import { failureOf, type Failure } from "../family/dialogs";
import { useUpdateDevice } from "./mutations";
import { seedVisible, visibleToSave } from "./visible-members";
import { useLayoutLabels } from "../home/layout-labels";

export interface DeviceFormProps {
  readonly device: Device;
  /** The active members, for the visible-members picker. */
  readonly members: readonly Member[];
  /** Called after a save. */
  readonly onSaved?: () => void;
}

const ORIENTATIONS: readonly Orientation[] = ["auto", "landscape", "portrait"];

/** The cards a display can show: every card but This month, which is the app's alone (BUD-6). */
const DISPLAY_CARDS: ReadonlySet<DashboardCard> = new Set(
  DASHBOARD_CARDS.filter((card) => card !== "budget"),
);

/** The form. */
export function DeviceForm({ device, members, onSaved }: DeviceFormProps) {
  const t = useTranslations("app.displays.editor");
  const themeNames = useTranslations("app.themeNames");
  const albumNames = useTranslations("photos.albums");
  const views = useTranslations("app.calendar.views");
  const choresViews = useTranslations("app.chores.view");
  const tabNames = useTranslations("display.rail");
  const layoutWords = useLayoutLabels();
  const household = useHousehold();
  const [name, setName] = useState(device.name);
  const [orientation, setOrientation] = useState<Orientation>(device.orientation);
  const [defaultView, setDefaultView] = useState<CalendarView>(device.defaultView);
  const [fontScale, setFontScale] = useState<FontScale>(device.settings.fontScale);
  const [theme, setTheme] = useState<DisplayTheme>(device.settings.theme);
  const [visible, setVisible] = useState<string[]>(() =>
    seedVisible(
      device.settings.visibleMemberIds,
      members.map((member) => member.id),
    ),
  );
  const [permissions, setPermissions] = useState(device.settings.permissions);
  const [night, setNight] = useState(device.settings.night);
  const [screensaver, setScreensaver] = useState(device.settings.screensaver);
  const albums = useAlbums();
  const nightId = useId();
  const [todayPanel, setTodayPanel] = useState(device.settings.todayPanel);
  const [keyboard, setKeyboard] = useState(device.settings.onScreenKeyboard);
  const keyboardId = useId();
  const [noTouch, setNoTouch] = useState(device.settings.noTouch);
  const noTouchId = useId();
  const [transitions, setTransitions] = useState(device.settings.screenTransitions);
  const transitionsId = useId();
  const [homeTab, setHomeTab] = useState(device.settings.homeTab);
  const [choresView, setChoresView] = useState(device.settings.choresView);
  // The display's own Home arrangement, or none for the household's (#813).
  const [dashboard, setDashboard] = useState<DashboardEntry[] | undefined>(
    device.settings.dashboard,
  );
  // Its own layout's scale (#1801), going with its own layout; the household's scale until it has one.
  const [dashboardScale, setDashboardScale] = useState(
    device.settings.dashboardScale ??
      household.data?.settings.dashboardScale ??
      DASHBOARD_SCALE.initial,
  );
  const dashboardId = useId();
  const todayId = useId();
  const [nameError, setNameError] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const update = useUpdateDevice();
  const eventsId = useId();
  const listsId = useId();

  async function save() {
    const trimmed = name.trim();
    setNameError(trimmed === "");
    if (trimmed === "") return;
    setFailure(null);
    try {
      await update.mutateAsync({
        id: device.id,
        body: {
          name: trimmed,
          orientation,
          defaultView,
          settings: {
            permissions,
            fontScale,
            theme,
            night,
            screensaver,
            todayPanel,
            onScreenKeyboard: keyboard,
            noTouch,
            screenTransitions: transitions,
            homeTab,
            choresView,
            // None is the household's arrangement: null drops the display's own, since a field left out keeps it.
            dashboard: dashboard ?? null,
            // Its scale goes with it (#1798): none shows the household's at the household's scale.
            dashboardScale: dashboard === undefined ? null : dashboardScale,
            // Everyone selected means everyone, including members added later.
            visibleMemberIds: visibleToSave(
              visible,
              members.map((member) => member.id),
            ),
          },
        },
      });
      onSaved?.();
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
      {/* Grouped in cards, as Settings' other pages are, so the page reads the same and nothing runs past its width. */}
      <Card>
        <CardContent className="flex flex-col gap-4">
          <TextField
            label={t("name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            autoComplete="off"
            error={nameError ? t("nameRequired") : undefined}
          />
          <Field label={t("orientation")}>
            <SegmentedControl
              label={t("orientation")}
              size="sm"
              value={orientation}
              onValueChange={setOrientation}
              options={ORIENTATIONS.map((value) => ({ value, label: t(`orientations.${value}`) }))}
            />
          </Field>
          {/* Eight tabs don't fit a row on a phone or a portrait tablet: a select does. */}
          {/* The tabs a display can open on (HOME_TABS): the choice shows once there is more than one. */}
          {HOME_TABS.length > 1 && (
            <SelectField
              label={t("homeTab")}
              value={HOME_TABS.includes(homeTab) ? homeTab : "home"}
              onValueChange={setHomeTab}
              options={HOME_TABS.map((value) => ({ value, label: tabNames(value) }))}
            />
          )}
          <Field label={t("defaultView")}>
            <SegmentedControl
              label={t("defaultView")}
              size="sm"
              className="max-w-full overflow-x-auto"
              value={defaultView}
              onValueChange={setDefaultView}
              options={CALENDAR_VIEWS.map((value) => ({ value, label: views(value) }))}
            />
          </Field>
          <Field label={t("choresView")}>
            <SegmentedControl
              label={t("choresView")}
              size="sm"
              value={choresView}
              onValueChange={setChoresView}
              options={CHORES_VIEWS.map((value) => ({ value, label: choresViews(value) }))}
            />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <FieldSet>
            <FieldLegend>{t("dashboard")}</FieldLegend>
            <div className="flex min-h-8 items-center justify-between gap-4">
              <div className="flex flex-col">
                <span id={dashboardId} className="text-body font-semibold">
                  {t("dashboardOwn")}
                </span>
                <span className="text-caption text-text-muted">{t("dashboardOwnHint")}</span>
              </div>
              <Switch
                aria-labelledby={dashboardId}
                checked={dashboard !== undefined}
                onCheckedChange={(own) => {
                  // Its own starts from the household's layout and scale, as it showed until now.
                  setDashboard(own ? layoutCards(household.data?.settings.dashboard) : undefined);
                  if (own) {
                    setDashboardScale(
                      household.data?.settings.dashboardScale ?? DASHBOARD_SCALE.initial,
                    );
                  }
                }}
              />
            </div>
            {dashboard !== undefined && (
              // Laid out on a preview of this display's screen, as it last reported it (#1801). A display never shows
              // This month (BUD-6), so it's left out, keeping the entry it has.
              <LayoutSettings
                value={{ cards: dashboard, scale: dashboardScale }}
                onChange={({ cards, scale }) => {
                  setDashboard(cards);
                  setDashboardScale(scale);
                }}
                cards={DISPLAY_CARDS}
                frame={displayFrame(device.screen, orientation, fontScale)}
                nameOf={layoutWords.nameOf}
                labels={layoutWords.labels}
              />
            )}
          </FieldSet>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Field label={t("fontScale")}>
            <SegmentedControl
              label={t("fontScale")}
              size="sm"
              value={fontScale}
              onValueChange={setFontScale}
              options={FONT_SCALES.map((value) => ({ value, label: t(`fontScales.${value}`) }))}
            />
          </Field>
          {/* The picker names itself: a label around it would say "Appearance" twice. */}
          <ThemePicker
            label={t("theme")}
            value={theme}
            onValueChange={setTheme}
            options={DISPLAY_THEMES.map((value) =>
              value === "household"
                ? { value, label: t("themes.household"), theme: null }
                : {
                    value,
                    label: themeNames(value),
                    theme: value === "seasonal" ? seasonPreview() : value,
                  },
            )}
          />
          <div className="flex flex-col gap-2">
            <MemberPicker
              label={t("visibleMembers")}
              members={members}
              selected={visible}
              onChange={setVisible}
            />
            <p className="text-caption text-text-muted">{t("visibleMembersHint")}</p>
          </div>
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={todayId} className="text-body font-semibold">
                {t("todayPanel")}
              </span>
              <span className="text-caption text-text-muted">{t("todayPanelHint")}</span>
            </div>
            <Switch
              aria-labelledby={todayId}
              checked={todayPanel}
              onCheckedChange={setTodayPanel}
            />
          </div>
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={keyboardId} className="text-body font-semibold">
                {t("keyboard")}
              </span>
              <span className="text-caption text-text-muted">{t("keyboardHint")}</span>
            </div>
            <Switch aria-labelledby={keyboardId} checked={keyboard} onCheckedChange={setKeyboard} />
          </div>
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={noTouchId} className="text-body font-semibold">
                {t("noTouch")}
              </span>
              <span className="text-caption text-text-muted">{t("noTouchHint")}</span>
            </div>
            <Switch aria-labelledby={noTouchId} checked={noTouch} onCheckedChange={setNoTouch} />
          </div>
          <div className="flex min-h-8 items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={transitionsId} className="text-body font-semibold">
                {t("screenTransitions")}
              </span>
              <span className="text-caption text-text-muted">{t("screenTransitionsHint")}</span>
            </div>
            <Switch
              aria-labelledby={transitionsId}
              checked={transitions}
              onCheckedChange={setTransitions}
            />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <FieldSet>
            <FieldLegend>{t("night")}</FieldLegend>
            <p className="text-caption text-text-muted">{t("nightHint")}</p>
            <div className="flex min-h-8 items-center justify-between gap-4">
              <span id={nightId} className="text-body">
                {t("nightEnabled")}
              </span>
              <Switch
                aria-labelledby={nightId}
                checked={night.enabled}
                onCheckedChange={(enabled) => {
                  setNight({ ...night, enabled });
                }}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t("nightStart")}
                type="time"
                value={night.start}
                onChange={(event) => {
                  setNight({ ...night, start: event.target.value });
                }}
              />
              <TextField
                label={t("nightEnd")}
                type="time"
                value={night.end}
                onChange={(event) => {
                  setNight({ ...night, end: event.target.value });
                }}
              />
            </div>
            <SegmentedControl
              label={t("nightStyle")}
              size="sm"
              value={night.style}
              onValueChange={(style) => {
                setNight({ ...night, style });
              }}
              options={(["dim", "black"] as const).map((value) => ({
                value,
                label: t(`nightStyles.${value}`),
              }))}
            />
          </FieldSet>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <ScreensaverFields
            value={screensaver}
            onChange={setScreensaver}
            albums={(albums.data ?? []).map((album) => ({
              id: album.id,
              name: album.kind === "recent" ? albumNames("recent") : album.name,
            }))}
          />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <FieldSet>
            <FieldLegend>{t("withoutPin")}</FieldLegend>
            <p className="text-caption text-text-muted">{t("withoutPinHint")}</p>
            <div className="flex min-h-8 items-center justify-between gap-4">
              <span id={eventsId} className="text-body">
                {t("editEvents")}
              </span>
              <Switch
                aria-labelledby={eventsId}
                checked={permissions.editEvents}
                onCheckedChange={(editEvents) => {
                  setPermissions({ ...permissions, editEvents });
                }}
              />
            </div>
            <div className="flex min-h-8 items-center justify-between gap-4">
              <div className="flex flex-col">
                <span id={listsId} className="text-body">
                  {t("editLists")}
                </span>
                <span className="text-caption text-text-muted">{t("editListsHint")}</span>
              </div>
              <Switch
                aria-labelledby={listsId}
                checked={permissions.editLists}
                onCheckedChange={(editLists) => {
                  setPermissions({ ...permissions, editLists });
                }}
              />
            </div>
          </FieldSet>
        </CardContent>
      </Card>
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t(`failures.${failure === "unavailable" ? "unavailable" : "invalid"}`)}
        </p>
      )}
      <Button type="submit" disabled={update.isPending} className="self-start">
        {update.isPending ? t("saving") : t("save")}
      </Button>
    </form>
  );
}

/** A labelled control that isn't a form field of its own. */
function Field({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <span aria-hidden className="text-body font-semibold">
        {label}
      </span>
      {children}
    </div>
  );
}
