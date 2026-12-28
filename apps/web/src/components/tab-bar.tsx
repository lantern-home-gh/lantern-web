// tab-bar.tsx: the display's bottom tab bar in portrait (SPEC Section 8.3); the app uses its sidebar instead. An icon
// above a short label per tab, the active one on a filled pill in the household accent.

// Each tab is a real link, so it works before the script runs; with it, the display handles the change itself.

"use client";

import { cn } from "@/lib/utils";
import type { MouseEvent, ReactNode } from "react";

/** One tab. */
export interface TabItem<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly icon: ReactNode;
  /** Where the tab goes, for the link and for `onSelect`. */
  readonly href: string;
  /** Something waiting there, such as reward requests to answer: a count on the icon, with its words. */
  readonly badge?: TabBadge;
}

/** A tab's count of what waits there. */
export interface TabBadge {
  readonly count: number;
  /** What the count means, for screen readers: "2 reward requests waiting". */
  readonly label: string;
}

/**
 * A count on a tab's icon pill, drawn only; {@link tabName} says it, after the tab's name.
 *
 * @param props - The badge.
 * @param props.badge - The count; none, or zero, draws nothing.
 */
export function TabCount({ badge }: { readonly badge: TabBadge | undefined }) {
  if (badge === undefined || badge.count === 0) return null;
  return (
    <span
      aria-hidden
      className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-member-coral-ink px-1 text-[0.625rem] font-extrabold text-member-coral-fill"
    >
      {badge.count > 9 ? "9+" : badge.count}
    </span>
  );
}

/**
 * A tab link's name with its badge's words after it, "Rewards, 2 reward requests waiting", for its `aria-label`.
 *
 * Named outright because words in a visually hidden span would be a box of their own, which name computation sets
 * apart with a space ("Rewards , 2 …", #888).
 *
 * @param label - The tab's label.
 * @param badge - The count and its words.
 * @returns The name, or undefined without a count, which leaves the link named by its label.
 */
export function tabName(label: string, badge: TabBadge | undefined): string | undefined {
  if (badge === undefined || badge.count === 0) return undefined;
  return `${label}, ${badge.label}`;
}

export interface TabBarProps<Value extends string> {
  /** Names the bar for screen readers. */
  readonly label: string;
  readonly items: readonly TabItem<Value>[];
  readonly value: Value;
  /** Called instead of following the link; the app moves itself. */
  readonly onSelect: (value: Value, href: string) => void;
  readonly className?: string;
}

/** The bar, fixed to the bottom edge; 56 px targets, 72 px tall with the labels. */
export function TabBar<Value extends string>({
  label,
  items,
  value,
  onSelect,
  className,
}: TabBarProps<Value>) {
  return (
    <nav
      aria-label={label}
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 flex h-14 items-stretch justify-around border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <a
            key={item.value}
            href={item.href}
            aria-current={active ? "page" : undefined}
            aria-label={tabName(item.label, item.badge)}
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              // Plain taps only: a modified click (new tab) keeps the browser's own behaviour.
              if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) {
                return;
              }
              event.preventDefault();
              onSelect(item.value, item.href);
            }}
            data-slot="touch"
            className="flex flex-1 flex-col items-center justify-center gap-0.5 text-caption font-semibold text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:text-text"
          >
            <span
              className={cn(
                "relative flex h-6 w-12 items-center justify-center rounded-full transition-colors duration-150 [&_svg]:size-4",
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
    </nav>
  );
}
