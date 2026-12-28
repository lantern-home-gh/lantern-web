// calendar.tsx: the calendar screen.

// The week, day, schedule, month, or multi-week view (`?view=`, with `?split=`, `?days=`, and `?weeks=`) for the day in
// the URL (`?date=`), paged by arrows or a swipe, with Today, the member filter from the header's chips, and the
// household's week start.
"use client";

import { Temporal, apiFetch, eventSchema, type MemberColor, type Occurrence } from "@app/shared";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { DayView } from "@/components/calendar/day-view";
import { LoadingDays } from "@/components/loading-skeletons";
import { MonthView } from "@/components/calendar/month-view";
import { ScheduleView } from "@/components/calendar/schedule-view";
import { WeekView } from "@/components/calendar/week-view";
import { FloatingActionButton } from "@/components/floating-action-button";
import { IconButton } from "@/components/icon-button";
import { MemberFilterChips } from "@/components/member-filter-chips";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Switch } from "@/components/ui/switch";
import { useOffline } from "@/lib/connectivity";
import { useCalendars, useHousehold, useMembers, useOccurrences } from "@/lib/queries";
import { DATE_PARAM, parseDateParam, setDateParam } from "@/lib/date-param";
import { useMediaQuery } from "@/lib/use-media-query";
import { useNow } from "@/lib/use-now";
import { useSwipe } from "@/lib/use-swipe";
import { useAddRequest } from "@/lib/add-request";
import { MEMBERS_PARAM, readVisible, toggleMember } from "../header";
import { appPath, navigate } from "../router";
import { ConfirmDialog, failureOf } from "./family/dialogs";
import { AssignMembersDialog } from "./calendar/assign-dialog";
import { EventDetailSheet } from "./calendar/detail";
import { EventEditorSheet, type Editing } from "./calendar/editor";
import { emptyEventForm, openEventForm } from "./calendar/form";
import { useDeleteEvent, useUpdateEvent } from "./calendar/mutations";
import { ScopeDialog } from "./calendar/scope-dialog";
import { ViewMenu } from "./calendar/view-menu";
import {
  DAYS_PARAM,
  SCHEDULE_DAY_OPTIONS,
  SPLIT_PARAM,
  VIEW_PARAM,
  WEEKS_PARAM,
  WEEK_OPTIONS,
  DEFAULT_WEEKS,
  pagedAnchor,
  parseDays,
  parseView,
  parseWeeks,
  viewRange,
  type CalendarView,
} from "./calendar/views";

/**
 * The calendar screen, shared by the app and the display (CAL-1).
 *
 * @param props - Who may change events, and where the screen is.
 * @param props.canEdit - Whether events can be added or edited (MEM-1: admins, adults, and displays with the no-PIN
 *   toggle on).
 * @param props.canDelete - Whether events can be deleted (MEM-1's `records.delete`: admins, adults, and a display only
 *   with an adult's PIN); `canEdit` by default.
 * @param props.surface - `display` puts the toolbar in the header's second row shape (SPEC Section 8.3), with the
 *   view switcher at its end; `app` is the phone's, with the switcher under the toolbar.
 * @param props.defaultView - The view without `?view=`: what the display was given at pairing (DSP-1). Without it,
 *   the app's: the week on a desktop, the schedule on a phone (SPEC Section 8.11).
 * @param props.requestPin - On a display, asks for a PIN and runs the action once elevated (DSP-4); with it, the
 *   edit and delete actions show even while `canEdit` is false.
 * @param props.memberIds - The members a display shows (DSP-2): the others' events, chips, and columns are left
 *   out; events with no members stay. Absent or `null` shows everyone.
 */
export function CalendarScreen({
  canEdit,
  canDelete = canEdit,
  surface = "app",
  defaultView,
  requestPin,
  memberIds = null,
}: {
  readonly canEdit: boolean;
  readonly canDelete?: boolean;
  readonly surface?: "app" | "display";
  readonly defaultView?: CalendarView;
  readonly requestPin?: (then: () => void) => void;
  readonly memberIds?: readonly string[] | null;
}) {
  const t = useTranslations("app.calendar");
  const header = useTranslations("app.header");
  const slotKinds = useTranslations("meals.slots");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const household = useHousehold();
  const everyone = useMembers(true);
  // The members this surface shows: a display can hide some of them (DSP-2).
  const members = {
    data: everyone.data?.filter((member) => memberIds === null || memberIds.includes(member.id)),
  };
  const calendars = useCalendars();
  const [selected, setSelected] = useState<Occurrence | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Occurrence | null>(null);
  const [hiding, setHiding] = useState<Occurrence | null>(null);
  const [assigning, setAssigning] = useState<Occurrence | null>(null);
  const [failure, setFailure] = useState<"invalid" | "unavailable" | null>(null);
  // The range's heading, which takes the focus once an event deleted or hidden from its detail has left the grid with
  // the button that opened it, rather than the page (#1397). Cancel still goes back to the event.
  const rangeRef = useRef<HTMLHeadingElement>(null);
  const focusRange = () => rangeRef.current;
  const remove = useDeleteEvent();
  const update = useUpdateEvent();
  const params = useSearchParams();
  const now = useNow(timeZone);
  const today = now.toPlainDate();
  const anchor = parseDateParam(params.get(DATE_PARAM)) ?? today;
  const weekStart = household.data?.weekStart ?? 0;
  // Below lg (a phone, a tablet, or a desktop window too narrow for the sidebar and seven columns) the app takes its
  // small-screen layouts: the agenda, the compact month, and a three-day week, since seven time columns there leave a
  // letter of each title. The display keeps its layouts at every size.
  const narrow = !useMediaQuery("(min-width: 64rem)") && surface === "app";
  const initialView = defaultView ?? (narrow ? "schedule" : "week");
  const view = parseView(params.get(VIEW_PARAM), initialView);
  const split = params.get(SPLIT_PARAM) === "1";
  // Five schedule columns suit a display; a phone fits three.
  const defaultDays = surface === "display" ? 5 : 3;
  const scheduleDays = parseDays(params.get(DAYS_PARAM), defaultDays);
  const weeks = parseWeeks(params.get(WEEKS_PARAM));
  const pagingView = narrow && view === "week" ? "schedule" : view;
  const range = viewRange(
    pagingView,
    anchor,
    weekStart,
    pagingView === view ? scheduleDays : 3,
    weeks,
  );
  const { first, length } = range;
  const days = Array.from({ length }, (_, index) => first.add({ days: index }));
  const rows = Array.from({ length: length / 7 }, (_, index) =>
    days.slice(index * 7, index * 7 + 7),
  );
  const occurrences = useOccurrences({
    start: first.toZonedDateTime(timeZone).toInstant().toString(),
    end: first.add({ days: length }).toZonedDateTime(timeZone).toInstant().toString(),
  });
  // Offline, a range that was never fetched (on a display, one outside its window) has nothing true to show: the
  // previous range's events stand in while loading online, but offline they would never be replaced (DSP-8).
  const offline = useOffline();
  const unavailable = offline && (occurrences.isPlaceholderData || occurrences.data === undefined);
  const visible = readVisible(params.get(MEMBERS_PARAM));
  const shownMembers = new Set((members.data ?? []).map((member) => member.id));
  const shown = (unavailable ? [] : (occurrences.data ?? []))
    // A hidden member's events stay off a display; events with no members are the household's and stay.
    .filter(
      (occurrence) =>
        memberIds === null ||
        occurrence.memberIds.length === 0 ||
        occurrence.memberIds.some((id) => shownMembers.has(id)),
    )
    .filter((occurrence) => visible === null || occurrence.memberIds.some((id) => visible.has(id)))
    // A birthday arrives with the member's name as its title (MEM-3), and a meal with its slot (MEAL-5): the label
    // is the client's to word.
    .map((occurrence) =>
      occurrence.source === "birthday"
        ? { ...occurrence, title: t("birthdayOf", { name: occurrence.title }) }
        : occurrence.meal === undefined
          ? occurrence
          : {
              ...occurrence,
              title: t("mealTitle", {
                slot: occurrence.meal.slotName ?? slotKinds(occurrence.meal.slotKind),
                meal: occurrence.title,
              }),
            },
    );
  const memberColors = new Map<string, MemberColor>(
    (members.data ?? []).map((member) => [member.id, member.color]),
  );
  const dateFormat = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
  const title =
    view === "day"
      ? new Intl.DateTimeFormat(locale, {
          weekday: "long",
          month: "long",
          day: "numeric",
          timeZone,
        }).format(toDate(first, timeZone))
      : view === "month"
        ? new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone }).format(
            toDate(anchor.with({ day: 1 }), timeZone),
          )
        : length === 1
          ? dateFormat.format(toDate(first, timeZone))
          : dateFormat.formatRange(
              toDate(first, timeZone),
              toDate(first.add({ days: length - 1 }), timeZone),
            );

  /**
   * Changes the URL's query, replacing the history entry (filters and views aren't pages to go back through).
   *
   * @param change - Edits the query in place.
   */
  const setQuery = (change: (search: URLSearchParams) => void) => {
    const search = new URLSearchParams(params);
    change(search);
    const query = search.toString();
    navigate(`${window.location.pathname}${query === "" ? "" : `?${query}`}`, { replace: true });
  };
  const goTo = (date: Temporal.PlainDate | null) => {
    setQuery((search) => {
      setDateParam(search, date, today);
    });
  };
  const setView = (next: CalendarView) => {
    setQuery((search) => {
      if (next === initialView) search.delete(VIEW_PARAM);
      else search.set(VIEW_PARAM, next);
    });
  };
  // The rows behind the occurrence hold the rule and the manual members the occurrence doesn't carry: the master's
  // rule, and a changed occurrence's own members from its override (see `openEventForm`). A failure stays on screen
  // until the next try clears it.
  const openEditor = (occurrence: Occurrence) => {
    setFailure(null);
    void openEventForm(occurrence, (id) => apiFetch(eventSchema, `/events/${id}`), timeZone)
      .then(({ form, master }) => {
        setSelected(null);
        setEditing({ form, eventId: master.id, occurrence, master });
      })
      .catch((error: unknown) => {
        setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
      });
  };
  // Runs an action that changes events, or asks for a PIN first when the display isn't allowed to (DSP-4).
  const guarded = (action: () => void) => {
    if (canEdit) action();
    else requestPin?.(action);
  };
  // Deleting is records.delete, which a display never has without a PIN, whatever its toggle (MEM-1, #1353).
  const guardedDelete = (action: () => void) => {
    if (canDelete) action();
    else requestPin?.(action);
  };
  const addEvent = () => {
    guarded(() => {
      setEditing({ form: emptyEventForm(anchor, now), eventId: null });
    });
  };
  // Home's quick add asks for a new event.
  useAddRequest(addEvent);
  const page = (direction: 1 | -1) => {
    goTo(pagedAnchor(pagingView, anchor, range, direction));
  };
  const swipe = useSwipe((direction) => {
    page(direction === "left" ? 1 : -1);
  });
  const openDay = (day: Temporal.PlainDate) => {
    setQuery((search) => {
      search.set(VIEW_PARAM, "day");
      setDateParam(search, day, today);
      if (initialView === "day") search.delete(VIEW_PARAM);
    });
  };

  // Sets a count the view shows (the schedule's days, the multi-week rows); the default leaves the URL.
  const setCount = (param: string, fallback: number) => (value: number) => {
    setQuery((search) => {
      if (value === fallback) search.delete(param);
      else search.set(param, String(value));
    });
  };
  // The toolbar's buttons are white pills on the warm page, as on the design canvas (docs/decisions/214-canvas-look.md).
  const previous = (
    <IconButton
      variant="outline"
      className="bg-surface"
      label={t(`paging.${pagingView}.previous`)}
      onClick={() => {
        page(-1);
      }}
    >
      <ChevronLeftIcon />
    </IconButton>
  );
  const next = (
    <IconButton
      variant="outline"
      className="bg-surface"
      label={t(`paging.${pagingView}.next`)}
      onClick={() => {
        page(1);
      }}
    >
      <ChevronRightIcon />
    </IconButton>
  );
  const switcher = (
    <SegmentedControl
      label={t("views.label")}
      value={view}
      onValueChange={setView}
      className="shrink-0"
      options={[
        { value: "week", label: t("views.week") },
        { value: "day", label: t("views.day") },
        { value: "schedule", label: t("views.schedule") },
        { value: "month", label: t("views.month") },
        { value: "multiweek", label: t("views.multiweek") },
      ]}
    />
  );
  // The view's own setting: the day view's split, the schedule's day count, or the multi-week row count.
  const viewOptions =
    view === "day" ? (
      <label className="flex items-center gap-2 text-caption font-semibold">
        <Switch
          size="sm"
          checked={split}
          onCheckedChange={(checked) => {
            setQuery((search) => {
              if (checked) search.set(SPLIT_PARAM, "1");
              else search.delete(SPLIT_PARAM);
            });
          }}
        />
        {t("views.split")}
      </label>
    ) : view === "schedule" ? (
      <SegmentedControl
        label={t("views.days")}
        size="sm"
        value={String(scheduleDays)}
        onValueChange={(value) => {
          setCount(DAYS_PARAM, defaultDays)(Number(value));
        }}
        options={SCHEDULE_DAY_OPTIONS.map((count) => ({
          value: String(count),
          label: String(count),
        }))}
      />
    ) : view === "multiweek" ? (
      <SegmentedControl
        label={t("views.weeks")}
        size="sm"
        value={String(weeks)}
        onValueChange={(value) => {
          setCount(WEEKS_PARAM, DEFAULT_WEEKS)(Number(value));
        }}
        options={WEEK_OPTIONS.map((count) => ({ value: String(count), label: String(count) }))}
      />
    ) : null;
  const paging = (
    <ButtonGroup>
      {previous}
      <Button
        variant="outline"
        className="bg-surface font-semibold"
        onClick={() => {
          goTo(null);
        }}
      >
        {t("today")}
      </Button>
      {next}
    </ButtonGroup>
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3" aria-label={t("title")}>
      {surface === "display" ? (
        // Row 2 of the display header: arrows and Today, the range, and the view's setting and switcher on the right.
        // Maia's controls are wide enough that where the calendar is under 56rem across (a 10-inch landscape display,
        // any portrait one, or one beside the Today panel), the range was cut to a few characters or squeezed out, so
        // there it takes a row of its own above the rest. The row is the query container, so the Today panel counts.
        <div className="@container flex flex-wrap items-center gap-3">
          {paging}
          <h2
            ref={rangeRef}
            tabIndex={-1}
            className="min-w-0 flex-1 truncate rounded-sm pl-2 text-title outline-none focus-visible:ring-2 focus-visible:ring-ring @max-[56rem]:order-first @max-[56rem]:basis-full @max-[56rem]:pl-0"
          >
            {title}
          </h2>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
            {viewOptions}
            {switcher}
          </div>
        </div>
      ) : (
        // The app's toolbar. From lg up (a desktop, with the sidebar open): paging, the range, the view's setting, the
        // view switcher, and Add event in one row. Below it the range leads, with the view menu and paging after it,
        // since five segments don't fit a phone; on a phone the range takes a row of its own, so it reads in full. The
        // member chips follow either way.
        <>
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <div className="hidden lg:flex">{paging}</div>
            <h1
              ref={rangeRef}
              tabIndex={-1}
              className="min-w-0 flex-1 truncate rounded-sm text-title outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:basis-full"
            >
              {title}
            </h1>
            <ViewMenu
              className="lg:hidden"
              view={view}
              onViewChange={setView}
              days={{
                value: scheduleDays,
                options: SCHEDULE_DAY_OPTIONS,
                onChange: setCount(DAYS_PARAM, defaultDays),
              }}
              weeks={{
                value: weeks,
                options: WEEK_OPTIONS,
                onChange: setCount(WEEKS_PARAM, DEFAULT_WEEKS),
              }}
              split={{
                value: split,
                onChange: (checked) => {
                  setQuery((search) => {
                    if (checked) search.set(SPLIT_PARAM, "1");
                    else search.delete(SPLIT_PARAM);
                  });
                },
              }}
            />
            <div className="ml-auto lg:hidden">{paging}</div>
            <div className="hidden items-center gap-2 lg:flex">
              {viewOptions}
              {switcher}
              {(canEdit || requestPin !== undefined) && (
                <Button className="font-semibold" onClick={addEvent}>
                  <PlusIcon data-icon="inline-start" />
                  {t("addEvent")}
                </Button>
              )}
            </div>
          </div>
          {members.data !== undefined && members.data.length > 0 && (
            <MemberFilterChips
              label={header("members")}
              members={members.data}
              visible={visible}
              onToggle={(id) => {
                toggleMember(
                  params,
                  (members.data ?? []).map((member) => member.id),
                  visible,
                  id,
                );
              }}
            />
          )}
        </>
      )}
      {unavailable && (
        <p className="text-body text-text-muted" role="status">
          {t("offlineRange")}
        </p>
      )}
      {household.data === undefined ? (
        // The view's own grid: a month's weeks, a week's or the schedule's columns, or a day's one.
        <LoadingDays
          label={t("loading")}
          columns={view === "day" ? 1 : pagingView === "schedule" ? scheduleDays : 7}
          rows={view === "month" || view === "multiweek" ? 5 : 1}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col touch-pan-y" {...swipe}>
          {view === "week" && (
            <WeekView
              days={days}
              today={today}
              now={now}
              occurrences={shown}
              memberColors={memberColors}
              timeZone={timeZone}
              locale={locale}
              hourCycle={household.data.timeFormat}
              startHour={household.data.settings.gridStart}
              endHour={household.data.settings.gridEnd}
              labels={{ allDay: t("allDay") }}
              onSelect={setSelected}
            />
          )}
          {view === "day" && (
            <DayView
              day={first}
              today={today}
              now={now}
              occurrences={shown}
              // The split follows the chips: a hidden member has no column.
              splitBy={
                split
                  ? (members.data ?? []).filter(
                      (member) => visible === null || visible.has(member.id),
                    )
                  : undefined
              }
              memberColors={memberColors}
              timeZone={timeZone}
              locale={locale}
              hourCycle={household.data.timeFormat}
              startHour={household.data.settings.gridStart}
              endHour={household.data.settings.gridEnd}
              labels={{ allDay: t("allDay"), everyone: t("everyone") }}
              onSelect={setSelected}
            />
          )}
          {(view === "month" || view === "multiweek") && (
            <MonthView
              fit
              weeks={rows}
              month={view === "month" ? anchor.toPlainYearMonth() : undefined}
              today={today}
              occurrences={shown}
              memberColors={memberColors}
              timeZone={timeZone}
              locale={locale}
              hourCycle={household.data.timeFormat}
              labels={{
                more: (count) => t("more", { count }),
                moreOn: (count, day) => t("moreOn", { count, day }),
                allDay: t("allDay"),
                empty: t("nothingPlanned"),
                openDay: t("openDay"),
              }}
              compact={narrow}
              onSelect={setSelected}
              onSelectDay={openDay}
            />
          )}
          {view === "schedule" && (
            <ScheduleView
              days={days}
              today={today}
              occurrences={shown}
              memberColors={memberColors}
              timeZone={timeZone}
              locale={locale}
              hourCycle={household.data.timeFormat}
              labels={{ allDay: t("allDay"), empty: t("nothingPlanned") }}
              layout={narrow ? "agenda" : "columns"}
              onSelect={setSelected}
            />
          )}
        </div>
      )}
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t(`failures.${failure}`)}
        </p>
      )}
      {(canEdit || requestPin !== undefined) && (
        <FloatingActionButton
          label={t("addEvent")}
          // The app's desktop toolbar has Add event, so the button is for smaller screens; the display's sits above its
          // bottom tab bar when it stands in portrait.
          className={surface === "display" ? "portrait:bottom-18" : "lg:hidden"}
          onClick={addEvent}
        >
          <PlusIcon />
        </FloatingActionButton>
      )}
      <EventDetailSheet
        occurrence={selected}
        onClose={() => {
          setSelected(null);
        }}
        members={members.data ?? []}
        calendars={calendars.data ?? []}
        timeZone={timeZone}
        locale={locale}
        hourCycle={household.data?.timeFormat ?? "h12"}
        canEdit={canEdit || requestPin !== undefined}
        surface={surface}
        onEdit={(occurrence) => {
          guarded(() => {
            openEditor(occurrence);
          });
        }}
        onDelete={(occurrence) => {
          guardedDelete(() => {
            setSelected(null);
            setDeleting(occurrence);
          });
        }}
        onAssign={(occurrence) => {
          guarded(() => {
            setSelected(null);
            setAssigning(occurrence);
          });
        }}
        onHide={(occurrence) => {
          guarded(() => {
            setSelected(null);
            setHiding(occurrence);
          });
        }}
        onCountdown={
          surface === "app"
            ? (occurrence) => {
                setSelected(null);
                const query = new URLSearchParams({
                  event: occurrence.eventId,
                  title: occurrence.title,
                });
                navigate(`${appPath("countdowns", "new")}?${query.toString()}`);
              }
            : undefined
        }
      />
      <ConfirmDialog
        open={hiding !== null}
        onOpenChange={(open) => {
          if (!open) setHiding(null);
        }}
        title={t("detail.hideTitle")}
        description={t("detail.hideDescription", { title: hiding?.title ?? "" })}
        confirmLabel={t("detail.hide")}
        focusAfterConfirm={focusRange}
        onConfirm={async () => {
          if (hiding !== null) {
            await update.mutateAsync({ id: hiding.eventId, body: { hidden: true } });
          }
        }}
      />
      <AssignMembersDialog
        occurrence={assigning}
        members={members.data ?? []}
        onClose={() => {
          setAssigning(null);
        }}
      />
      <EventEditorSheet
        editing={editing}
        onClose={() => {
          setEditing(null);
        }}
        members={members.data ?? []}
        calendars={calendars.data ?? []}
        timeZone={timeZone}
        locale={locale}
        weekStart={weekStart}
        hourCycle={household.data?.timeFormat ?? "h12"}
      />
      <ConfirmDialog
        open={deleting?.recurring === false}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("detail.deleteTitle")}
        description={t("detail.deleteDescription", { title: deleting?.title ?? "" })}
        confirmLabel={t("detail.delete")}
        focusAfterConfirm={focusRange}
        onConfirm={async () => {
          if (deleting !== null) {
            await remove.mutateAsync({ id: deleting.eventId, title: deleting.title });
          }
        }}
      />
      <ScopeDialog
        open={deleting?.recurring === true}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        mode="delete"
        warn={[]}
        focusAfterChoose={focusRange}
        onChoose={async (scope) => {
          if (deleting === null) return;
          await remove.mutateAsync({
            id: deleting.eventId,
            scope,
            instance: deleting.originalStart,
            title: deleting.title,
          });
        }}
      />
    </section>
  );
}

/**
 * A `Date` for `Intl.DateTimeFormat`, which formats nothing else.
 *
 * @param day - The day.
 * @param timeZone - The zone.
 * @returns Its midnight as a `Date`.
 */
function toDate(day: Temporal.PlainDate, timeZone: string): Date {
  // eslint-disable-next-line no-restricted-syntax -- Intl needs a Date; no arithmetic happens here.
  return new Date(day.toZonedDateTime(timeZone).epochMilliseconds);
}
