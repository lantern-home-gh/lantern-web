// period-pager.tsx: back and forward a month or a year at a time, with the period shown between the buttons.
"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";

/**
 * The budget's pager (SPEC Section 8.14): the period it shows, announced as it changes, between buttons that move it
 * back and forward.
 *
 * @param props - What it shows and does.
 * @param props.label - The period, such as "March 2031" or "2031".
 * @param props.previousLabel - The back button's name, such as "Previous month".
 * @param props.nextLabel - The forward button's name.
 * @param props.onPrevious - Moves back a period.
 * @param props.onNext - Moves forward a period.
 */
export function PeriodPager({
  label,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
}: {
  readonly label: string;
  readonly previousLabel: string;
  readonly nextLabel: string;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <IconButton label={previousLabel} variant="outline" onClick={onPrevious}>
        <ChevronLeftIcon />
      </IconButton>
      <span aria-live="polite" className="min-w-32 text-center text-body font-extrabold">
        {label}
      </span>
      <IconButton label={nextLabel} variant="outline" onClick={onNext}>
        <ChevronRightIcon />
      </IconButton>
    </div>
  );
}
