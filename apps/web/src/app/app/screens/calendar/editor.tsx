// editor.tsx: the event editor, a centred card on the display and wider screens and a bottom drawer on phones.

// Title, all-day switch, date and time fields with their pickers, location, notes, the avatar member picker, the simple
// repeat choices, and the calendar when there are several. Creates or changes a whole event; repeating events ask which
// occurrences through the scope dialog, offered only the choices that can take the change.
"use client";

import {
  Temporal,
  type Calendar,
  type CalendarEvent,
  type EventScope,
  type EventUpdateBody,
  type Member,
  type Occurrence,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { DateField } from "@/components/date-field";
import { MemberPicker } from "@/components/member-picker";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { failureOf } from "../family/dialogs";
import {
  REPEATS,
  WEEKDAYS,
  droppedRuleParts,
  startDayLeftOut,
  toEventUpdateBody,
  toNewEventBody,
  validateEventForm,
  sameWhen,
  withRepeat,
  withStartDate,
  type EventForm,
  type EventFormErrors,
  type OpenedEvent,
  type Weekday,
} from "./form";
import { useCreateEvent, useUpdateEvent } from "./mutations";
import { editScopes } from "./scope-choices";
import { ScopeDialog } from "./scope-dialog";

/** What the editor is open on: a new event, or an existing one with the occurrence it was opened from. */
export interface Editing {
  readonly form: EventForm;
  readonly eventId: string | null;
  /** The occurrence the editor was opened from; its key names the instance for the scopes. */
  readonly occurrence?: Occurrence;
  /** The row behind it (the series master for a series), for the whole-series time and the exceptions count. */
  readonly master?: CalendarEvent;
}

export interface EventEditorSheetProps {
  /** What is being edited; none closes the sheet. */
  readonly editing: Editing | null;
  readonly onClose: () => void;
  readonly members: readonly Member[];
  readonly calendars: readonly Calendar[];
  readonly timeZone: string;
  readonly locale: string;
  /** The household's first day of the week, for the date grid: 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  readonly hourCycle: "h12" | "h24";
}

/** The editor. */
export function EventEditorSheet({
  editing,
  onClose,
  members,
  calendars,
  timeZone,
  locale,
  weekStart,
  hourCycle,
}: EventEditorSheetProps) {
  return (
    <ResponsiveDialog
      open={editing !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className="sm:max-w-lg"
    >
      {editing !== null && (
        <EditorForm
          // A fresh form per event, so switching events never keeps the previous fields.
          key={editing.eventId ?? "new"}
          initial={editing.form}
          eventId={editing.eventId}
          occurrence={editing.occurrence ?? null}
          master={editing.master ?? null}
          onClose={onClose}
          members={members}
          calendars={calendars}
          timeZone={timeZone}
          locale={locale}
          weekStart={weekStart}
          hourCycle={hourCycle}
        />
      )}
    </ResponsiveDialog>
  );
}

/** The fields, validation, and the save. */
function EditorForm({
  initial,
  eventId,
  occurrence,
  master,
  onClose,
  members,
  calendars,
  timeZone,
  locale,
  weekStart,
  hourCycle,
}: {
  readonly initial: EventForm;
  readonly eventId: string | null;
  readonly occurrence: Occurrence | null;
  readonly master: CalendarEvent | null;
  readonly onClose: () => void;
  readonly members: readonly Member[];
  readonly calendars: readonly Calendar[];
  readonly timeZone: string;
  readonly locale: string;
  readonly weekStart: number;
  readonly hourCycle: "h12" | "h24";
}) {
  const t = useTranslations("app.calendar.editor");
  const notesId = useId();
  // Only local calendars take events; the birthdays one is virtual (MEM-3).
  const pickable = calendars.filter((calendar) => calendar.kind === "local");
  const [form, setForm] = useState<EventForm>(initial);
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [failure, setFailure] = useState<"invalid" | "unavailable" | null>(null);
  const create = useCreateEvent();
  const update = useUpdateEvent();
  const pending = create.isPending || update.isPending;
  const allDayId = useId();
  const patch = (changes: Partial<EventForm>) => {
    setForm((current) => ({ ...current, ...changes }));
  };
  const weekdayName = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const longWeekdayName = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });

  const [asking, setAsking] = useState(false);
  const recurring = occurrence?.recurring === true && master !== null && master.rrule !== null;
  // An update sends only the fields the person changed, measured against what the editor opened with.
  const opened: OpenedEvent | undefined =
    master === null ? undefined : { form: initial, rrule: master.rrule };

  /**
   * Saves at a scope. For "all", the form's time of day applies to the series' own first day, and a changed time
   * or rule clears the series' exceptions (CAL-4), later ones for "following", which the dialog warned about. "This"
   * sends no rule or calendar, which one occurrence doesn't have of its own.
   *
   * @param scope - Which occurrences.
   */
  async function save(scope: EventScope) {
    setFailure(null);
    try {
      if (eventId === null) {
        await create.mutateAsync(toNewEventBody(form, timeZone));
      } else if (!recurring) {
        await update.mutateAsync({
          id: eventId,
          body: toEventUpdateBody(form, timeZone, { opened }),
          title: form.title.trim(),
        });
      } else {
        const body = toEventUpdateBody(form, timeZone, {
          opened,
          ...(scope === "all" ? { seriesWhen: master.when } : {}),
          occurrenceOnly: scope === "this",
        });
        await update.mutateAsync({
          id: eventId,
          body,
          scope,
          instance: occurrence.originalStart,
          title: form.title.trim(),
        });
      }
      onClose();
    } catch (error) {
      setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
      throw error;
    }
  }

  function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const found = validateEventForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (recurring) {
      setAsking(true);
      return;
    }
    save("all").catch(() => undefined);
  }

  // "All" and "following" clear the exceptions (later ones, for "following") only when the time or the rule changes;
  // the dialog warns then. "Following" counts every exception, since an override's key isn't known here.
  const warn: EventScope[] = [];
  if (master !== null && master.exceptions > 0) {
    const ruleChanged = (body: EventUpdateBody) =>
      body.rrule !== undefined && body.rrule !== master.rrule;
    const allBody = toEventUpdateBody(form, timeZone, { seriesWhen: master.when, opened });
    if (
      ruleChanged(allBody) ||
      (allBody.when !== undefined && !sameWhen(allBody.when, master.when))
    ) {
      warn.push("all");
    }
    const followingBody = toEventUpdateBody(form, timeZone, { opened });
    if (ruleChanged(followingBody) || followingBody.when !== undefined) warn.push("following");
  }
  // Rule parts the form can't show, which a new repeat would drop.
  const drops = master !== null && droppedRuleParts(master.rrule, form).length > 0;
  // The scopes that can take the change, with what each leaves out of it.
  const scopes = recurring ? editScopes(form, initial) : null;
  // A weekly repeat starting on a day it leaves out first happens on the next day chosen. An existing series keeps its
  // own start, unless "This and following" moves it, which the scope dialog notes.
  const leftOut = recurring ? null : startDayLeftOut(form);

  return (
    // `contents`: the header, body, and footer below lay out in the dialog's or drawer's own rows.
    <form onSubmit={submit} className="contents">
      <ScopeDialog
        open={asking}
        onOpenChange={setAsking}
        mode="edit"
        warn={warn}
        {...(scopes === null ? {} : { choices: scopes.choices, notes: scopes.notes })}
        onChoose={(scope) => save(scope)}
      />
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">
          {eventId === null ? t("newTitle") : t("editTitle")}
        </ResponsiveDialogTitle>
        {recurring && <ResponsiveDialogDescription>{t("description")}</ResponsiveDialogDescription>}
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <TextField
          label={t("title")}
          value={form.title}
          onChange={(event) => {
            patch({ title: event.target.value });
          }}
          error={errors.title === undefined ? undefined : t("errors.title")}
          autoComplete="off"
        />
        <div className="flex min-h-8 items-center justify-between gap-4">
          <Label id={allDayId}>{t("allDay")}</Label>
          <Switch
            aria-labelledby={allDayId}
            checked={form.allDay}
            onCheckedChange={(checked) => {
              patch({ allDay: checked });
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <DateField
            label={t("startDate")}
            value={form.startDate}
            onValueChange={(startDate) => {
              setForm((current) => withStartDate(current, startDate));
            }}
            weekStart={weekStart}
            locale={locale}
            pickLabel={t("pickStartDate")}
          />
          {!form.allDay && (
            <TimeField
              label={t("startTime")}
              value={form.startTime}
              onValueChange={(startTime) => {
                patch({ startTime });
              }}
              locale={locale}
              hourCycle={hourCycle}
              pickLabel={t("pickStartTime")}
            />
          )}
          <DateField
            label={t("endDate")}
            value={form.endDate}
            onValueChange={(endDate) => {
              patch({ endDate });
            }}
            weekStart={weekStart}
            locale={locale}
            pickLabel={t("pickEndDate")}
            error={errors.end === undefined ? undefined : t(`errors.${errors.end}`)}
          />
          {!form.allDay && (
            <TimeField
              label={t("endTime")}
              value={form.endTime}
              onValueChange={(endTime) => {
                patch({ endTime });
              }}
              locale={locale}
              hourCycle={hourCycle}
              pickLabel={t("pickEndTime")}
            />
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t("members")}</Label>
          <MemberPicker
            label={t("members")}
            members={members}
            selected={form.memberIds}
            onChange={(selected) => {
              patch({ memberIds: selected, membersManual: true });
            }}
          />
          {!form.membersManual && (
            <p className="text-caption text-text-muted">{t("membersDefault")}</p>
          )}
        </div>
        <SelectField
          label={t("repeat")}
          value={form.repeat}
          onValueChange={(repeat) => {
            setForm((current) => withRepeat(current, repeat));
          }}
          options={REPEATS.map((repeat) => ({ value: repeat, label: t(`repeats.${repeat}`) }))}
        />
        {drops && (
          <p className="text-caption text-member-coral-ink" role="alert">
            {t("repeatDrops")}
          </p>
        )}
        {form.repeat === "weekly" && (
          <div className="flex flex-col gap-2">
            <ToggleGroup
              multiple
              variant="outline"
              aria-label={t("weekdays")}
              value={[...form.weekdays]}
              onValueChange={(values: unknown[]) => {
                // Kept in the week's order, whatever order the days were tapped in.
                patch({ weekdays: WEEKDAYS.filter((day): day is Weekday => values.includes(day)) });
              }}
              className="flex-wrap"
            >
              {WEEKDAYS.map((day, index) => (
                <ToggleGroupItem key={day} value={day}>
                  {/* 2024-01-01 is a Monday; the names come from the locale. */}
                  {weekdayName.format(weekdayDate(index))}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {errors.weekdays !== undefined && (
              <p className="text-caption text-member-coral-ink" role="alert">
                {t("errors.weekdays")}
              </p>
            )}
            {leftOut !== null && (
              <p className="text-caption text-member-coral-ink" role="status">
                {t("startDayLeftOut", {
                  day: longWeekdayName.format(weekdayDate(WEEKDAYS.indexOf(leftOut))),
                })}
              </p>
            )}
          </div>
        )}
        {pickable.length > 1 && (
          <SelectField
            label={t("calendar")}
            value={form.calendarId ?? pickable[0]?.id ?? ""}
            onValueChange={(calendarId) => {
              patch({ calendarId });
            }}
            options={pickable.map((calendar) => ({ value: calendar.id, label: calendar.name }))}
          />
        )}
        <TextField
          label={t("location")}
          value={form.location}
          onChange={(event) => {
            patch({ location: event.target.value });
          }}
          autoComplete="off"
        />
        <Field>
          <FieldLabel htmlFor={notesId}>{t("notes")}</FieldLabel>
          <Textarea
            id={notesId}
            value={form.description}
            onChange={(event) => {
              patch({ description: event.target.value });
            }}
          />
        </Field>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="submit" className="flex-1" disabled={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
      </ResponsiveDialogFooter>
    </form>
  );
}

/**
 * A `Date` on a known Monday plus some days, only for `Intl` to name the weekday.
 *
 * @param offset - Days after Monday.
 * @returns The `Date`.
 */
function weekdayDate(offset: number): Date {
  const day = Temporal.PlainDate.from("2024-01-01").add({ days: offset });
  // eslint-disable-next-line no-restricted-syntax -- Intl needs a Date; no arithmetic happens here.
  return new Date(day.toZonedDateTime("UTC").epochMilliseconds);
}
