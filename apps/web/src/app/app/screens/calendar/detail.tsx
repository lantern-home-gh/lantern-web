// detail.tsx: an event's detail, a centred card on the display and wider screens and a bottom drawer on phones.

// Title, time, the forecast when it reaches the event, location with a map link (a QR code on displays), notes, member
// avatars, the source calendar, and Edit and Delete for those allowed to change events; an imported event (a feed's, an
// invite's, or a linked household's) says it's read only, a feed's when it last synced too, and offers only Hide and
// "Who's it for?", a meal offers only Open in Meals, and a to-do only Open list.
"use client";

import { Temporal, type Calendar, type Member, type Occurrence } from "@app/shared";
import { useTranslations } from "next-intl";
import { MemberAvatar } from "@/components/member-avatar";
import { QrCode } from "@/components/qr-code";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { HourglassIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { navigate, screenPath } from "@/lib/navigation";
import { EVERYONE, WHOSE_PARAM } from "../todos/whose";
import { useSyncStatus } from "../calendars/sync-status";
import { EventWeather } from "../weather/event-weather";
import { originOf } from "./sources";

export interface EventDetailSheetProps {
  /** The occurrence shown; none closes the sheet. */
  readonly occurrence: Occurrence | null;
  readonly onClose: () => void;
  readonly members: readonly Member[];
  readonly calendars: readonly Calendar[];
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  /** Whether the person may edit and delete (MEM-1). */
  readonly canEdit: boolean;
  /** On a display the location is a QR code to scan, not a link (DSP-5, CAL-3). */
  readonly surface?: "app" | "display";
  readonly onEdit: (occurrence: Occurrence) => void;
  readonly onDelete: (occurrence: Occurrence) => void;
  /** Opens "Who's it for?" for an imported event, whose title and time can't change here (CAL-7). */
  readonly onAssign: (occurrence: Occurrence) => void;
  /** Asks to hide an imported event's series from every view (CAL-7). */
  readonly onHide: (occurrence: Occurrence) => void;
  /** Opens a new countdown to the event (CAL-10); left out where countdowns aren't managed (the display). */
  readonly onCountdown?: (occurrence: Occurrence) => void;
}

/** The detail. */
export function EventDetailSheet({
  occurrence,
  onClose,
  members,
  calendars,
  timeZone,
  locale,
  hourCycle,
  canEdit,
  surface = "app",
  onEdit,
  onDelete,
  onAssign,
  onHide,
  onCountdown,
}: EventDetailSheetProps) {
  const t = useTranslations("app.calendar.detail");
  const shown =
    occurrence === null ? [] : members.filter((m) => occurrence.memberIds.includes(m.id));
  const calendar = calendars.find((c) => c.id === occurrence?.calendarId);
  const syncStatus = useSyncStatus();
  const origin = occurrence === null ? null : originOf(occurrence.source);
  // Every event stored from elsewhere, whose title and time the server keeps as they came (CAL-7).
  const imported = origin === "imported";
  // A meal's day, which Open in Meals opens the plan on (MEAL-5); null for anything else.
  const mealDay =
    occurrence?.source === "meal" && occurrence.when.allDay
      ? occurrence.when.startDate.toString()
      : null;
  // A to-do's list, which Open list opens in To-dos (LST-8); null for anything else.
  const todoList = occurrence?.source === "todo" ? (occurrence.todo?.listId ?? null) : null;
  // The virtual occurrences, which nothing on the calendar can change or count down to.
  const virtual = origin === "virtual";
  return (
    <ResponsiveDialog
      open={occurrence !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className="sm:max-w-md"
    >
      {occurrence !== null && (
        <>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle className="text-title">{occurrence.title}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-body text-text">
              {whenText(occurrence, timeZone, locale, hourCycle, t("allDay"))}
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <dl className="flex flex-col gap-3 text-body">
              <EventWeather occurrence={occurrence} timeZone={timeZone} />
              {occurrence.location !== null && (
                <div>
                  <dt className="text-caption text-text-muted">{t("location")}</dt>
                  <dd className="flex flex-col gap-2">
                    {/* A geo: URI opens the phone's own maps app; nothing is sent until the person taps it. A
                        display can't navigate away, so it shows the same URI as a code to scan. */}
                    {surface === "display" ? (
                      <>
                        <span>{occurrence.location}</span>
                        <QrCode
                          value={`geo:0,0?q=${encodeURIComponent(occurrence.location)}`}
                          label={t("scanLocation")}
                        />
                      </>
                    ) : (
                      <a
                        className="text-primary underline underline-offset-4"
                        href={`geo:0,0?q=${encodeURIComponent(occurrence.location)}`}
                      >
                        {occurrence.location}
                      </a>
                    )}
                  </dd>
                </div>
              )}
              {occurrence.description !== null && (
                <div>
                  <dt className="text-caption text-text-muted">{t("notes")}</dt>
                  <dd className="whitespace-pre-wrap">{occurrence.description}</dd>
                </div>
              )}
              <div>
                <dt className="text-caption text-text-muted">{t("members")}</dt>
                <dd className="mt-1 flex flex-wrap gap-2">
                  {shown.length === 0
                    ? t("nobody")
                    : shown.map((member) => (
                        <MemberAvatar
                          key={member.id}
                          name={member.name}
                          color={member.color}
                          emoji={member.avatarEmoji ?? undefined}
                          buddy={member.buddyId ?? null}
                          photoUrl={member.avatarUrl}
                          size="sm"
                        />
                      ))}
                </dd>
              </div>
              {calendar !== undefined && (
                <div>
                  <dt className="text-caption text-text-muted">{t("calendar")}</dt>
                  <dd>{calendar.name}</dd>
                  {imported && (
                    // Only a subscribed calendar has a sync to report; `syncStatus` is null for the rest.
                    <dd className="text-caption text-text-muted">
                      {[syncStatus(calendar), t("readOnly")].filter(Boolean).join(" · ")}
                    </dd>
                  )}
                </div>
              )}
            </dl>
            {canEdit && onCountdown !== undefined && !virtual && (
              <Button
                variant="ghost"
                className="mt-3 self-start"
                onClick={() => {
                  onCountdown(occurrence);
                }}
              >
                <HourglassIcon data-icon="inline-start" />
                {t("countdown")}
              </Button>
            )}
          </ResponsiveDialogBody>
          {canEdit && imported && (
            <ResponsiveDialogFooter>
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  onHide(occurrence);
                }}
              >
                {t("hide")}
              </Button>
              <Button
                className="flex-1"
                onClick={() => {
                  onAssign(occurrence);
                }}
              >
                {t("assign")}
              </Button>
            </ResponsiveDialogFooter>
          )}
          {/* A meal is the plan's (MEAL-5): it changes in Meals, which opens on its week. */}
          {mealDay !== null && (
            <ResponsiveDialogFooter>
              <Button
                className="flex-1"
                onClick={() => {
                  onClose();
                  navigate(`${screenPath(surface, "meals")}?date=${mealDay}`);
                }}
              >
                {t("openInMeals")}
              </Button>
            </ResponsiveDialogFooter>
          )}
          {/* A to-do is its list's (LST-8): it changes, and is checked, in To-dos, which opens on its list. */}
          {todoList !== null && (
            <ResponsiveDialogFooter>
              <Button
                className="flex-1"
                onClick={() => {
                  onClose();
                  // Everyone's, so a phone, which starts on its member's own, still shows the to-do tapped.
                  navigate(`${screenPath(surface, "todos", todoList)}?${WHOSE_PARAM}=${EVERYONE}`);
                }}
              >
                {t("openList")}
              </Button>
            </ResponsiveDialogFooter>
          )}
          {canEdit && !imported && !virtual && (
            <ResponsiveDialogFooter>
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  onDelete(occurrence);
                }}
              >
                {t("delete")}
              </Button>
              <Button
                className="flex-1"
                onClick={() => {
                  onEdit(occurrence);
                }}
              >
                {t("edit")}
              </Button>
            </ResponsiveDialogFooter>
          )}
        </>
      )}
    </ResponsiveDialog>
  );
}

/**
 * The occurrence's time as text: a date range for all-day events, a date with a time range otherwise.
 *
 * @param occurrence - The occurrence.
 * @param timeZone - The household zone.
 * @param locale - The household locale.
 * @param hourCycle - 12 or 24 hours.
 * @param allDay - The "All day" label.
 * @returns The text.
 */
export function whenText(
  occurrence: Occurrence,
  timeZone: string,
  locale: string,
  hourCycle: "h12" | "h24",
  allDay: string,
): string {
  const { when } = occurrence;
  if (when.allDay) {
    const dates = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone,
    });
    const last = when.endDate.subtract({ days: 1 });
    const range = last.equals(when.startDate)
      ? dates.format(toDate(when.startDate.toZonedDateTime(timeZone).toInstant()))
      : dates.formatRange(
          toDate(when.startDate.toZonedDateTime(timeZone).toInstant()),
          toDate(last.toZonedDateTime(timeZone).toInstant()),
        );
    return `${allDay}, ${range}`;
  }
  const format = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone,
  });
  return format.formatRange(toDate(when.start), toDate(when.end));
}

/**
 * A `Date` for `Intl`, which formats nothing else.
 *
 * @param instant - The instant.
 * @returns The `Date`.
 */
function toDate(instant: Temporal.Instant): Date {
  // eslint-disable-next-line no-restricted-syntax -- Intl needs a Date; no arithmetic happens here.
  return new Date(instant.epochMilliseconds);
}
