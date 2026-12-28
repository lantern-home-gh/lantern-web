// checked-section.tsx: the checked items at the bottom of a list, or To-dos' done ones (SPEC Section 8.7), folded
// into "Checked (N)" or "Done (N)" with a Clear button beside it.
"use client";

import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export interface CheckedSectionProps {
  /** The trigger's text, such as "Checked (2)" or "Done (3)". */
  readonly title: string;
  readonly clearLabel: string;
  /** Clears the checked items; without it there is no Clear button. */
  readonly onClear?: () => void;
  /**
   * Where the focus goes as Clear is pressed, such as the list's heading: clearing takes the section away, Clear with
   * it, which would drop the focus on the page (WCAG 2.4.3, #1394). Moved only while Clear has the focus.
   */
  readonly focusAfterClear?: () => HTMLElement | null;
  /** Open at first; closed by default. */
  readonly defaultOpen?: boolean;
  /** The checked items' rows. */
  readonly children: ReactNode;
}

/** shadcn's Collapsible under a rule: the trigger (its chevron turns while open) and Clear, then the rows. */
export function CheckedSection({
  title,
  clearLabel,
  onClear,
  focusAfterClear,
  defaultOpen = false,
  children,
}: CheckedSectionProps) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="mt-2 border-t border-border pt-2">
      <div className="flex items-center gap-1.5">
        <CollapsibleTrigger
          render={<Button variant="ghost" size="sm" className="group text-text-muted" />}
        >
          <ChevronRightIcon className="transition-transform group-data-[panel-open]:rotate-90" />
          {title}
        </CollapsibleTrigger>
        <span className="flex-1" />
        {onClear !== undefined && (
          <Button
            variant="outline"
            size="sm"
            onClick={(event) => {
              // The focus moves on before the clear, which may first ask for a display's PIN in a dialog of its own.
              // After a press it moves without scrolling (a key press has `detail` 0), so the list doesn't jump.
              if (focusAfterClear !== undefined && event.currentTarget.matches(":focus")) {
                focusAfterClear()?.focus({ preventScroll: event.detail > 0 });
              }
              onClear();
            }}
          >
            {clearLabel}
          </Button>
        )}
      </div>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
