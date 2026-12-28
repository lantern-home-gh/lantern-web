// box-import-progress.tsx: one recipe box import in Settings: where from, how far it has got, and what became of its
// recipes, or why it stopped.
"use client";

export interface BoxImportProgressProps {
  /** Such as "From Mealie at mealie.local". */
  readonly title: string;
  /** Such as "12 of 40: 10 added, 2 skipped" or the reason it stopped. */
  readonly status: string;
  /** Recipes read so far, and how many there are; a total of 0 shows no bar. */
  readonly read: number;
  readonly total: number;
  readonly failing: boolean;
}

/** The import's line, and a bar while it has recipes to read. */
export function BoxImportProgress({ title, status, read, total, failing }: BoxImportProgressProps) {
  return (
    <li className="flex flex-col gap-1 py-3">
      <span className="text-body font-semibold">{title}</span>
      <span
        className={failing ? "text-caption text-member-coral-ink" : "text-caption text-text-muted"}
      >
        {status}
      </span>
      {total > 0 && (
        <div
          role="progressbar"
          aria-label={title}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={read}
          className="h-2 overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className="h-full rounded-full bg-brand transition-[width]"
            style={{ width: `${String(Math.round((read / total) * 100))}%` }}
          />
        </div>
      )}
    </li>
  );
}
