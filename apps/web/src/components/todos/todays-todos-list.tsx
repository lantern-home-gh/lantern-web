// todays-todos-list.tsx: the Today panel's to-dos: each with its list's colour, its text and list's name, and its due
// chip, the overdue ones in coral, as on the To-dos page.

import type { MemberColor } from "@app/shared";
import { cn } from "@/lib/utils";

/** A to-do as the list shows it. */
export interface TodaysTodoRow {
  readonly id: string;
  readonly text: string;
  /** Its list's name and colour. */
  readonly list: string;
  readonly color: MemberColor;
  /** The due chip: a time today, or "Overdue: …" once past; null for a to-do due today with no time. */
  readonly chip: { readonly text: string; readonly overdue: boolean } | null;
}

/**
 * The rows, one per to-do, in the order given: a dot in the list's colour, the text in semibold over the list's name
 * in muted caption, and the chip at the end.
 *
 * @param props - The rows.
 * @param props.rows - The to-dos.
 * @returns The list.
 */
export function TodaysTodosList(props: { readonly rows: readonly TodaysTodoRow[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {props.rows.map((row) => (
        <li key={row.id} className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: `var(--member-${row.color}-accent)` }}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body font-semibold">{row.text}</span>
            <span className="truncate text-caption text-text-muted">{row.list}</span>
          </span>
          {row.chip !== null && (
            <span
              className={cn(
                "shrink-0 text-caption font-bold tabular-nums",
                row.chip.overdue ? "text-member-coral-ink" : "text-text-muted",
              )}
            >
              {row.chip.text}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
