// schedule-picker.tsx: how often a chore comes round, picked as a kind of schedule with its details (how often,
// which weekdays, which day of the month), with the result in plain words beneath.
"use client";

import {
  MAX_EVERY,
  SCHEDULE_KINDS,
  scheduleOfKind,
  type ScheduleForm,
  type Temporal,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { NumberStepper } from "@/components/number-stepper";
import { SelectField } from "@/components/select-field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { nthMessage, scheduleWords, weekdayName } from "./schedule-words";

export interface SchedulePickerProps {
  readonly value: ScheduleForm;
  readonly onChange: (value: ScheduleForm) => void;
  /** The chore's first day, which fills in a kind when it's picked. */
  readonly startsOn: Temporal.PlainDate;
  /** The household's first day of the week, 0 Sunday to 6 Saturday, for the order of the weekdays. */
  readonly weekStart: number;
}

/** What each kind counts between its occurrences. */
const UNITS = {
  daily: "daily",
  weekly: "weekly",
  monthly_day: "monthly",
  monthly_weekday: "monthly",
} as const;

/**
 * The picker: the kind, then how often in a `NumberStepper`, then the kind's own choice (weekday toggles, a day of the month,
 * or a weekday's place in the month), then the schedule in words, announced as it changes. A weekly schedule keeps at
 * least one day: the last can't be turned off. Days of the month run 1 to 28, which every month has, and the last;
 * a later day a chore already has stays offered.
 */
export function SchedulePicker({ value, onChange, startsOn, weekStart }: SchedulePickerProps) {
  const t = useTranslations("chores.picker");
  const words = useTranslations("chores.schedule");
  const locale = useLocale();
  // The week in the household's order, as Temporal's weekdays (Monday is 1).
  const week = Array.from({ length: 7 }, (_, index) => ((weekStart + 6 + index) % 7) + 1);
  const monthDays = Array.from({ length: 28 }, (_, index) => index + 1);
  if (value.kind === "monthly_day" && value.day > 28) monthDays.push(value.day);
  return (
    <div className="flex flex-col gap-3">
      <SelectField
        label={t("repeats")}
        value={value.kind}
        onValueChange={(kind) => {
          onChange(scheduleOfKind(kind, startsOn, value));
        }}
        options={SCHEDULE_KINDS.map((kind) => ({ value: kind, label: t(`kinds.${kind}`) }))}
      />
      {"every" in value && (
        <NumberStepper
          value={value.every}
          onChange={(every) => {
            onChange({ ...value, every });
          }}
          min={1}
          max={MAX_EVERY}
          label={t("often")}
          valueText={t(`every.${UNITS[value.kind]}`, { count: value.every })}
          fewerLabel={t("fewer")}
          moreLabel={t("more")}
        />
      )}
      {value.kind === "weekly" && (
        <ToggleGroup
          multiple
          variant="outline"
          aria-label={t("days")}
          value={value.days.map(String)}
          onValueChange={(values: unknown[]) => {
            const days = week.filter((day) => values.includes(String(day)));
            if (days.length > 0) onChange({ ...value, days: days.sort((a, b) => a - b) });
          }}
          className="flex-wrap"
        >
          {week.map((day) => (
            <ToggleGroupItem key={day} value={String(day)} aria-label={weekdayName(day, locale)}>
              {weekdayName(day, locale, "short")}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {value.kind === "monthly_day" && (
        <SelectField
          label={t("day")}
          value={String(value.day)}
          onValueChange={(day) => {
            onChange({ ...value, day: Number(day) });
          }}
          options={[
            ...monthDays.map((day) => ({ value: String(day), label: words("ordinal", { day }) })),
            { value: "-1", label: t("lastDay") },
          ]}
        />
      )}
      {value.kind === "monthly_weekday" && (
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label={t("nth")}
            value={String(value.nth)}
            onValueChange={(nth) => {
              onChange({ ...value, nth: Number(nth) });
            }}
            options={[1, 2, 3, 4, -1].map((nth) => ({
              value: String(nth),
              label: words(nthMessage(nth)),
            }))}
          />
          <SelectField
            label={t("weekday")}
            value={String(value.weekday)}
            onValueChange={(weekday) => {
              onChange({ ...value, weekday: Number(weekday) });
            }}
            options={week.map((day) => ({ value: String(day), label: weekdayName(day, locale) }))}
          />
        </div>
      )}
      <p aria-live="polite" className="text-body font-semibold text-text-muted">
        {scheduleWords(value, startsOn, locale, (key, values) => words(key, values))}
      </p>
    </div>
  );
}
