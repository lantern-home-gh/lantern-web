// dashboard-arranger.tsx: Home's cards in their order, each shown or hidden with a switch and moved a place up or down
// with buttons, the accessible way to rearrange them. Customise and Settings → Household both use it.
"use client";

import type { DashboardCard, DashboardEntry } from "@app/shared";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { moveCard, showCard } from "./dashboard-arrange";

export interface DashboardArrangerProps {
  /** Names the list for screen readers: "Home's cards". */
  readonly label: string;
  /** The arrangement, complete. */
  readonly entries: readonly DashboardEntry[];
  /** A card's name, as Home titles it. */
  readonly nameOf: (card: DashboardCard) => string;
  readonly labels: {
    /** The switch: "Show Meals". */
    readonly show: (name: string) => string;
    readonly up: (name: string) => string;
    readonly down: (name: string) => string;
  };
  /** Called with the whole arrangement after each change. */
  readonly onChange: (entries: DashboardEntry[]) => void;
}

/** The cards, numbered in order, a hidden one's name muted. */
export function DashboardArranger({
  label,
  entries,
  nameOf,
  labels,
  onChange,
}: DashboardArrangerProps) {
  return (
    <ol aria-label={label} className="divide-y divide-border rounded-card border">
      {entries.map((entry, index) => {
        const name = nameOf(entry.card);
        return (
          <li key={entry.card} className="flex items-center gap-2 px-3 py-1.5">
            <span className="w-5 text-caption text-text-muted tabular-nums">{index + 1}</span>
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm font-semibold",
                !entry.visible && "text-text-muted",
              )}
            >
              {name}
            </span>
            <Switch
              aria-label={labels.show(name)}
              checked={entry.visible}
              onCheckedChange={(visible) => {
                onChange(showCard(entries, entry.card, visible));
              }}
            />
            <IconButton
              size="sm"
              label={labels.up(name)}
              disabled={index === 0}
              onClick={() => {
                onChange(moveCard(entries, index, -1));
              }}
            >
              <ArrowUpIcon />
            </IconButton>
            <IconButton
              size="sm"
              label={labels.down(name)}
              disabled={index === entries.length - 1}
              onClick={() => {
                onChange(moveCard(entries, index, 1));
              }}
            >
              <ArrowDownIcon />
            </IconButton>
          </li>
        );
      })}
    </ol>
  );
}
