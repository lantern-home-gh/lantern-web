// due-button.tsx: quick add's due day as a pill that says the day chosen, or No date, and opens the days to choose from:
// today, tomorrow, none, or any day in a month grid.

// Not a native date input: iOS draws an empty one as a blank box, with no hint of what it's for (#2052).
"use client";

import type { Temporal } from "@app/shared";
import { CalendarIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DayGrid } from "@/components/day-grid";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { dueText } from "./due";

export interface DueButtonProps {
  readonly day: Temporal.PlainDate | null;
  readonly onDayChange: (day: Temporal.PlainDate | null) => void;
  /** Today in the household's zone. */
  readonly today: Temporal.PlainDate;
  /** The household's first day of the week: 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
}

/** The pill and its popover, which closes on a choice. */
export function DueButton({ day, onDayChange, today, weekStart }: DueButtonProps) {
  const t = useTranslations("app.todos.add");
  const near = useTranslations("app.lists.due");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  // No time is shown, so the household's clock doesn't matter here.
  const when =
    dueText({ dueDate: day, dueTime: null }, today, locale, "h24", {
      yesterday: near("yesterday"),
      today: near("today"),
      tomorrow: near("tomorrow"),
    }) ?? t("noDate");
  const choose = (next: Temporal.PlainDate | null) => {
    onDayChange(next);
    setOpen(false);
  };
  const quick = [
    { label: near("today"), value: today },
    { label: near("tomorrow"), value: today.add({ days: 1 }) },
    { label: t("noDate"), value: null },
  ];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            aria-label={t("due", { when })}
            className={cn("text-caption font-semibold", day === null && "text-text-muted")}
          />
        }
      >
        <CalendarIcon data-icon="inline-start" />
        {when}
      </PopoverTrigger>
      <PopoverContent aria-label={t("due", { when })} className="w-auto gap-0 p-0" align="start">
        <div className="flex flex-wrap gap-1.5 px-3 pt-3">
          {quick.map(({ label, value }) => {
            const chosen = value === null ? day === null : day !== null && value.equals(day);
            return (
              <Button
                key={label}
                size="sm"
                variant={chosen ? "secondary" : "outline"}
                aria-pressed={chosen}
                onClick={() => {
                  choose(value);
                }}
              >
                {label}
              </Button>
            );
          })}
        </div>
        <DayGrid selected={day} weekStart={weekStart} locale={locale} onSelect={choose} />
      </PopoverContent>
    </Popover>
  );
}
