// progress-ring.tsx: how much of a column's day is done, as a ring that fills with the count inside it ("3 / 5"), named
// in words for screen readers.

import { cn } from "@/lib/utils";

/**
 * The ring: a faint track and an arc for the share done, in the text's colour, so a column header tints it.
 *
 * @param props - The count.
 * @param props.done - How many are done.
 * @param props.total - How many there are.
 * @param props.label - The count in words: "3 of 5 done".
 * @param props.className - Size: `size-15` by default.
 * @param props.tight - For a small ring (36 px): the count without spaces, in smaller type, so "10/12" still fits.
 */
export function ProgressRing({
  done,
  total,
  label,
  className = "size-15",
  tight = false,
}: {
  readonly done: number;
  readonly total: number;
  readonly label: string;
  readonly className?: string;
  readonly tight?: boolean;
}) {
  const circumference = 2 * Math.PI * 25;
  const share = total === 0 ? 0 : Math.min(done / total, 1);
  return (
    <span
      role="img"
      aria-label={label}
      className={`relative grid shrink-0 place-items-center ${className}`}
    >
      <svg aria-hidden viewBox="0 0 60 60" className="absolute inset-0 size-full -rotate-90">
        <circle
          cx="30"
          cy="30"
          r="25"
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.18}
          strokeWidth={6}
        />
        <circle
          cx="30"
          cy="30"
          r="25"
          fill="none"
          stroke="currentColor"
          strokeWidth={6}
          strokeLinecap="round"
          strokeDasharray={`${(circumference * share).toFixed(1)} ${circumference.toFixed(1)}`}
        />
      </svg>
      <span
        aria-hidden
        className={cn(
          "font-extrabold tabular-nums",
          tight ? "text-[0.6875rem] tracking-tight" : "text-caption",
        )}
      >
        {tight ? `${String(done)}/${String(total)}` : `${String(done)} / ${String(total)}`}
      </span>
    </span>
  );
}
