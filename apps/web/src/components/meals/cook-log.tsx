// cook-log.tsx: a recipe's Made it log: each day it was made, newest first, who recorded it, and the note they left,
// with a way to remove an entry made by mistake.

import type { RecipeCook } from "@app/shared";
import { XIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { focusRowProps } from "@/lib/use-focus-handoff";

export interface CookLogProps {
  readonly cooks: readonly RecipeCook[];
  /** Names the list for screen readers. */
  readonly label: string;
  /** A day as the page shows it, such as "6 Oct 2026". */
  readonly formatDate: (cook: RecipeCook) => string;
  /** Who recorded an entry, or null when no one did (a display without a PIN) or they've gone. */
  readonly recordedBy: (cook: RecipeCook) => string | null;
  /** The remove button's name for an entry, such as "Remove 6 Oct 2026". */
  readonly removeLabel: (cook: RecipeCook) => string;
  /** Removes an entry; no remove buttons without it. */
  readonly onRemove?: (cook: RecipeCook) => void;
}

/**
 * The log as a list: the day in bold, who recorded it beside it, the note under them. Each entry is a row a screen can
 * hand the focus to (`focusTargetAfter`), by its id, as one is removed.
 */
export function CookLog({
  cooks,
  label,
  formatDate,
  recordedBy,
  removeLabel,
  onRemove,
}: CookLogProps) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border">
      {cooks.map((cook) => {
        const by = recordedBy(cook);
        return (
          <li key={cook.id} {...focusRowProps(cook.id)} className="flex items-start gap-2 py-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-body">
                <span className="font-bold">{formatDate(cook)}</span>
                {by !== null && <span className="text-text-muted"> · {by}</span>}
              </p>
              {cook.note !== null && (
                <p className="text-body whitespace-pre-line text-text-muted">{cook.note}</p>
              )}
            </div>
            {onRemove !== undefined && (
              <IconButton
                label={removeLabel(cook)}
                size="sm"
                onClick={() => {
                  onRemove(cook);
                }}
              >
                <XIcon />
              </IconButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}
