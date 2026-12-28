// used-bar.tsx: how much of a plan is used, as a bar with the percentage beside it, coral once past the plan.
"use client";

import { cn } from "@/lib/utils";

/**
 * A budget row's % used or % of plan (BUD-6): a bar filled to the share used, coral past the plan for spending, and the
 * percentage in words beside it; a dash with nothing planned.
 *
 * @param props - What it shows.
 * @param props.ratio - Actual over planned, as a fraction; null with nothing planned.
 * @param props.over - True when it reads as bad: spending past its plan.
 * @param props.label - The bar's name, such as "Groceries, % used".
 * @param props.percent - The percentage in the household's words, such as "108%".
 */
export function UsedBar({
  ratio,
  over,
  label,
  percent,
}: {
  readonly ratio: number | null;
  readonly over: boolean;
  readonly label: string;
  readonly percent: string;
}) {
  if (ratio === null) return <span className="text-text-muted">–</span>;
  const width = Math.min(Math.max(ratio, 0), 1) * 100;
  return (
    <span className="flex min-w-28 items-center gap-2">
      <span
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuetext={percent}
        className="h-2 flex-1 overflow-hidden rounded-pill bg-surface-muted"
      >
        <span
          className={cn(
            "block h-full rounded-pill",
            over ? "bg-member-coral-accent" : "bg-member-teal-accent",
          )}
          style={{ width: `${String(width)}%` }}
        />
      </span>
      <span
        className={cn("w-12 text-right tabular-nums", over ? "text-member-coral-ink" : "text-text")}
      >
        {percent}
      </span>
    </span>
  );
}
