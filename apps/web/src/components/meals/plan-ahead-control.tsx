// plan-ahead-control.tsx: Meals' Plan ahead: a button that goes to the next week still to plan, and beside it a menu
// with the device's own choice to open Meals on that week.

// MEAL-9 (#1918). Joined as one control, so the choice sits by what it changes, for everyone, editors or not.
"use client";

import { CalendarArrowUpIcon, ChevronDownIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { FocusableButton } from "@/components/focusable-button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The control's words. */
export interface PlanAheadWords {
  /** The button: "Plan ahead". */
  readonly planAhead: string;
  /** The menu button's name. */
  readonly options: string;
  /** The choice: "Open Meals on the week to plan". */
  readonly openOnIt: string;
}

/**
 * The control.
 *
 * @param props - The control.
 * @param props.words - Its words.
 * @param props.available - Whether the week to plan is known; while it isn't, the button is unavailable.
 * @param props.onPlanAhead - Goes to the week to plan.
 * @param props.openOnIt - Whether this device opens Meals on the week to plan.
 * @param props.onOpenOnItChange - Keeps the choice.
 */
export function PlanAheadControl({
  words,
  available,
  onPlanAhead,
  openOnIt,
  onOpenOnItChange,
}: {
  readonly words: PlanAheadWords;
  readonly available: boolean;
  readonly onPlanAhead: () => void;
  readonly openOnIt: boolean;
  readonly onOpenOnItChange: (on: boolean) => void;
}) {
  return (
    <ButtonGroup>
      {/* Focusable while the week isn't known yet, so it never drops the focus as it turns available. */}
      <FocusableButton
        variant="outline"
        className="bg-surface font-semibold"
        disabled={!available}
        onClick={onPlanAhead}
      >
        <CalendarArrowUpIcon data-icon="inline-start" />
        {words.planAhead}
      </FocusableButton>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<IconButton variant="outline" className="bg-surface" label={words.options} />}
        >
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuCheckboxItem
            closeOnClick
            checked={openOnIt}
            onCheckedChange={(checked) => {
              onOpenOnItChange(checked);
            }}
          >
            {words.openOnIt}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}
