// nav-rail.tsx: the display's navigation rail (SPEC Section 8.3): an icon above a short label for each tab, the
// active one on an accent pill, and a footer slot for what is pinned to the bottom (the Settings lock).

"use client";

import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TabCount, tabName, type TabItem } from "./tab-bar";

export interface NavRailProps<Value extends string> {
  /** The rail's accessible name. */
  readonly label: string;
  readonly items: readonly TabItem<Value>[];
  /** The active tab. */
  readonly value: Value;
  /** Called on a plain tap; a modified click keeps the browser's own behaviour. */
  readonly onSelect: (value: Value, href: string) => void;
  /** Pinned to the bottom, under a rule. */
  readonly footer?: ReactNode;
  readonly className?: string;
}

/** The rail, 4rem wide (96 px at the display's scale) and full height; the TabBar takes its place in portrait. */
export function NavRail<Value extends string>({
  label,
  items,
  value,
  onSelect,
  footer,
  className,
}: NavRailProps<Value>) {
  return (
    <nav
      aria-label={label}
      className={cn(
        "flex w-16 shrink-0 flex-col items-stretch border-r border-border bg-sidebar py-2",
        className,
      )}
    >
      <div className="flex flex-1 flex-col items-stretch gap-1">
        {items.map((item) => {
          const active = item.value === value;
          return (
            <a
              key={item.value}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={tabName(item.label, item.badge)}
              onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) {
                  return;
                }
                event.preventDefault();
                onSelect(item.value, item.href);
              }}
              data-slot="touch"
              className="flex h-12 flex-col items-center justify-center gap-0.5 text-caption font-semibold text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:text-text"
            >
              <span
                className={cn(
                  "relative flex h-6 w-10 items-center justify-center rounded-full transition-colors duration-150 [&_svg]:size-4",
                  active && "bg-primary text-primary-foreground",
                )}
              >
                <span aria-hidden className="contents">
                  {item.icon}
                </span>
                <TabCount badge={item.badge} />
              </span>
              {item.label}
            </a>
          );
        })}
      </div>
      {footer !== undefined && (
        <div className="flex flex-col items-center gap-2 border-t border-border pt-3">{footer}</div>
      )}
    </nav>
  );
}
