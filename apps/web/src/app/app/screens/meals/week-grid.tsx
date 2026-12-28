// week-grid.tsx: the Meals week (SPEC Section 8.8): on a wide screen a table of day columns, headed as the calendar's
// week is with today on the accent circle, by slot rows labelled in their colours.

// On a phone the same week as one list of days. Cells hold the meals' cards, which the screen draws, or a faint "+" to
// add one.
"use client";

import type { MealEntry, MealSlot, Temporal } from "@app/shared";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { DayHeading, toDate } from "@/components/calendar/time-grid";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cellKey } from "./week";

interface WeekProps<Entry extends MealEntry> {
  readonly days: readonly Temporal.PlainDate[];
  readonly today: Temporal.PlainDate;
  /** The slots shown, top to bottom. */
  readonly slots: readonly MealSlot[];
  /** The meals by cell, from `mealCells`. */
  readonly cells: ReadonlyMap<string, Entry[]>;
  readonly locale: string;
  readonly timeZone: string;
  readonly slotName: (slot: MealSlot) => string;
  /** A meal's card. */
  readonly card: (entry: Entry) => ReactNode;
  /** An empty cell's content, such as an add button; nothing without it. */
  readonly empty?: (day: Temporal.PlainDate, slot: MealSlot) => ReactNode;
  /** A control in a day's heading's corner, on its date's row, such as Add to groceries; nothing without it. */
  readonly dayAction?: (day: Temporal.PlainDate) => ReactNode;
}

/** A slot's label: its name on its own fill, after a dot in its colour, so the colour isn't the only sign. */
function SlotLabel({ slot, name }: { readonly slot: MealSlot; readonly name: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-pill py-1 pr-3 pl-2 text-sm font-extrabold"
      style={{
        backgroundColor: `var(--member-${slot.color}-fill)`,
        color: `var(--member-${slot.color}-ink)`,
      }}
    >
      <span
        aria-hidden
        className="size-2.5 rounded-pill"
        style={{ backgroundColor: `var(--member-${slot.color}-accent)` }}
      />
      {name}
    </span>
  );
}

/**
 * The faint "+" an empty cell holds, which adds a meal on its day and in its slot (MEAL-2).
 *
 * @param props - The button.
 * @param props.label - What it adds, for screen readers ("Add Lunch on Tuesday 10").
 * @param props.onClick - Opens the editor on that day and slot.
 * @param props.focusKey - A key the screen finds it by to give it the focus, as `data-meal-focus`, such as once the
 *   cell's last meal is deleted.
 */
export function AddMealCell({
  label,
  onClick,
  focusKey,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly focusKey?: string;
}) {
  return (
    <Button
      variant="ghost"
      className="h-full min-h-12 w-full rounded-lg text-text-muted/60 hover:text-text"
      aria-label={label}
      data-meal-focus={focusKey}
      onClick={onClick}
    >
      <PlusIcon />
    </Button>
  );
}

/**
 * The week as a table: a column per day, a row per slot, today's cells tinted in the accent under its filled date.
 */
export function WeekGrid<Entry extends MealEntry>({
  days,
  today,
  slots,
  cells,
  locale,
  timeZone,
  slotName,
  card,
  empty,
  dayAction,
  label,
}: WeekProps<Entry> & {
  /** The table's caption, for screen readers. */
  readonly label: string;
}) {
  return (
    <table className="w-full min-w-[56rem] table-fixed border-separate border-spacing-2">
      <caption className="sr-only">{label}</caption>
      <thead>
        <tr>
          <td className="w-28" />
          {days.map((day) => (
            // Every day's heading the same height, today's marked by its filled date alone, and the day's action (Add to
            // groceries) in the corner on the date's row, not under it (#762).
            <th key={day.toString()} scope="col" className="relative py-1.5 font-normal">
              <span className="flex flex-col items-center">
                <DayHeading day={day} today={today} locale={locale} timeZone={timeZone} />
              </span>
              <span className="absolute right-0 bottom-1.5">{dayAction?.(day)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {slots.map((slot) => (
          <tr key={slot.id}>
            <th scope="row" className="pt-2 text-left align-top font-normal">
              <SlotLabel slot={slot} name={slotName(slot)} />
            </th>
            {days.map((day) => {
              const entries = cells.get(cellKey(day, slot.id)) ?? [];
              return (
                <td
                  key={day.toString()}
                  className={cn(
                    "h-20 rounded-xl p-1.5 align-top",
                    day.equals(today) ? "bg-primary/10" : "bg-surface-muted",
                  )}
                >
                  {/* Only an empty cell's box fills it, for the "+": Chromium resolves `h-full` against the cell's own
                      80 px, so a box of meals held to it never grew its row, and its cards ran over the cell below
                      (#822). Left at its content's height, it grows the row. */}
                  <div className={cn("flex flex-col gap-1.5", entries.length === 0 && "h-full")}>
                    {entries.length === 0 ? empty?.(day, slot) : entries.map(card)}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The week as a list of days, for a phone: each day's heading ("Today" and "Tomorrow" in the locale's words, as the
 * calendar's agenda has it), then its meals by slot; a day with none says so.
 */
export function WeekAgenda<Entry extends MealEntry>({
  days,
  today,
  slots,
  cells,
  locale,
  timeZone,
  slotName,
  card,
  emptyLabel,
  dayAction,
}: WeekProps<Entry> & {
  /** What a day with no meals says. */
  readonly emptyLabel: string;
}) {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const dateText = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone,
  });
  return (
    <div className="flex flex-col gap-4">
      {days.map((day) => {
        const offset = today.until(day, { largestUnit: "days" }).days;
        const near = offset === 0 || offset === 1 ? relative.format(offset, "day") : null;
        const meals = slots.flatMap((slot) => {
          const entries = cells.get(cellKey(day, slot.id)) ?? [];
          return entries.length === 0 ? [] : [{ slot, entries }];
        });
        return (
          <section
            key={day.toString()}
            aria-label={dateText.format(toDate(day, timeZone))}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                className="text-sm font-extrabold"
                aria-current={offset === 0 ? "date" : undefined}
              >
                {near === null ? (
                  dateText.format(toDate(day, timeZone))
                ) : (
                  <>
                    {near.charAt(0).toLocaleUpperCase(locale) + near.slice(1)}{" "}
                    <span className="font-medium text-text-muted">
                      {dateText.format(toDate(day, timeZone))}
                    </span>
                  </>
                )}
              </h2>
              {dayAction?.(day)}
            </div>
            {meals.length === 0 ? (
              <p className="text-caption text-text-muted">{emptyLabel}</p>
            ) : (
              meals.map(({ slot, entries }) => (
                <div key={slot.id} className="flex items-start gap-2">
                  <span className="flex w-24 shrink-0 items-center gap-1.5 pt-2 text-caption font-bold text-text-muted">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-pill"
                      style={{ backgroundColor: `var(--member-${slot.color}-accent)` }}
                    />
                    <span className="truncate">{slotName(slot)}</span>
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">{entries.map(card)}</div>
                </div>
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}
