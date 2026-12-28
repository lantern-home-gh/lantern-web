// list-sync-row.tsx: one list sync in Settings: its Lantern list, where it goes, its last run or its error, and Sync
// now and Remove.
"use client";

import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface ListSyncRowProps {
  /** Such as "Grocery → Shopping List in Home Assistant". */
  readonly title: string;
  /** The last run in words, or the error's; shown in coral when `failing`. */
  readonly status: string;
  readonly failing: boolean;
  /** A run is due or under way, so Sync now waits. */
  readonly syncing: boolean;
  readonly labels: {
    readonly syncNow: string;
    readonly syncing: string;
    readonly remove: string;
    /** The buttons' names: each starts with its visible words, then the sync's title, as voice control needs. */
    readonly syncNowFor: string;
    /** Sync now's name while it waits, starting with "Syncing". */
    readonly syncingFor: string;
    readonly removeFor: string;
  };
  readonly onSyncNow: () => void;
  readonly onRemove: () => void;
}

/** The row: the sync's title and status, then its two buttons, which wrap under them on a phone. */
export function ListSyncRow({
  title,
  status,
  failing,
  syncing,
  labels,
  onSyncNow,
  onRemove,
}: ListSyncRowProps) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 flex-col">
        <span className="text-body font-semibold">{title}</span>
        <span
          className={
            failing ? "text-caption text-member-coral-ink" : "text-caption text-text-muted"
          }
        >
          {status}
        </span>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={syncing ? labels.syncingFor : labels.syncNowFor}
          disabled={syncing}
          onClick={onSyncNow}
        >
          <RefreshCwIcon
            className={syncing ? "animate-spin motion-reduce:animate-none" : undefined}
          />
          {syncing ? labels.syncing : labels.syncNow}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={labels.removeFor}
          onClick={onRemove}
        >
          {labels.remove}
        </Button>
      </div>
    </li>
  );
}
