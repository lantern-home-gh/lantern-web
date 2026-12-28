// view-menu.tsx: the phone's view switcher: one button naming the view, opening a menu of the five views and the
// current view's own setting; a choice closes it. Five segments don't fit a phone's width; wider screens keep the row.
"use client";

import { ChevronDownIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { CALENDAR_VIEWS, type CalendarView } from "./views";

/** A count the view can show (the schedule's days, the multi-week rows), its choices, and how to change it. */
export interface CountSetting {
  readonly value: number;
  readonly options: readonly number[];
  readonly onChange: (value: number) => void;
}

export interface ViewMenuProps {
  readonly view: CalendarView;
  readonly onViewChange: (view: CalendarView) => void;
  /** The schedule's day count; shown while the schedule is the view. */
  readonly days: CountSetting;
  /** The multi-week view's rows; shown while it is the view. */
  readonly weeks: CountSetting;
  /** Whether the day view splits by member; shown while the day is the view. */
  readonly split: { readonly value: boolean; readonly onChange: (split: boolean) => void };
  readonly className?: string;
}

/**
 * The view menu. The trigger's name starts with "View" and ends with the view it shows, so the visible text is part
 * of the accessible name (WCAG 2.5.3).
 *
 * @param props - The view, its settings, and their setters.
 * @param props.view - The view shown.
 * @param props.onViewChange - Switches the view.
 * @param props.days - The schedule's day count.
 * @param props.weeks - The multi-week view's rows.
 * @param props.split - Whether the day view splits by member.
 * @param props.className - Classes for the trigger, such as hiding it on wider screens.
 * @returns The trigger button; the menu opens over the page.
 */
export function ViewMenu({ view, onViewChange, days, weeks, split, className }: ViewMenuProps) {
  const t = useTranslations("app.calendar.views");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={`${t("label")}: ${t(view)}`}
            className={cn("bg-surface font-semibold", className)}
          />
        }
      >
        {t(view)}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={view}
            onValueChange={(value: CalendarView) => {
              onViewChange(value);
            }}
          >
            {CALENDAR_VIEWS.map((option) => (
              <DropdownMenuRadioItem key={option} value={option} closeOnClick>
                {t(option)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {view === "schedule" && <CountGroup label={t("days")} setting={days} />}
        {view === "multiweek" && <CountGroup label={t("weeks")} setting={weeks} />}
        {view === "day" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              closeOnClick
              checked={split.value}
              onCheckedChange={(checked) => {
                split.onChange(checked);
              }}
            >
              {t("split")}
            </DropdownMenuCheckboxItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A labelled radio group of counts, under a separator. */
function CountGroup({
  label,
  setting,
}: {
  readonly label: string;
  readonly setting: CountSetting;
}) {
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={setting.value}
          onValueChange={(value: number) => {
            setting.onChange(value);
          }}
        >
          {setting.options.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} closeOnClick>
              {String(option)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    </>
  );
}
