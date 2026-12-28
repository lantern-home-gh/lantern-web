// bottom-bar.tsx: the phone app's bottom navigation: a floating glass capsule of tabs, an icon above a short label
// each. The look is `.bottom-bar` in globals.css.

// Tabs are real links, so a modified click still opens a tab; a plain tap moves the app. A tab that opens a menu (More,
// the sidebar's sheet) is a button.
"use client";

import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tabName, TabCount, type TabBadge } from "./tab-bar";

/** One tab of the bar. */
export interface BottomBarItem<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly icon: ReactNode;
  /** Where the tab goes, for the link and for `onSelect`. */
  readonly href: string;
  /** Something waiting there, such as reward requests to answer: a count on the icon, with its words. */
  readonly badge?: TabBadge;
  /** Opens a menu rather than going somewhere: a button that says it opens a dialog. */
  readonly opensMenu?: boolean;
}

export interface BottomBarProps<Value extends string> {
  /** Names the bar's landmark for screen readers. */
  readonly label: string;
  readonly items: readonly BottomBarItem<Value>[];
  /** The current tab, marked for screen readers too; null when no tab leads where the app is. */
  readonly value: Value | null;
  /** Called instead of following a link, and for a tab that opens a menu. */
  readonly onSelect: (value: Value, href: string) => void;
  /**
   * Out of the way: slid down and inert, while the keyboard is up or something covers the screen. It stays mounted, so
   * it slides back rather than popping in.
   */
  readonly hidden?: boolean;
  readonly className?: string;
}

/**
 * The bar, fixed above the bottom edge and its safe area. Every target is at least 44 px, the current tab is
 * `aria-current="page"`, and a badge's count is in its tab's name. Its props are {@link BottomBarProps}.
 */
export function BottomBar<Value extends string>({
  label,
  items,
  value,
  onSelect,
  hidden = false,
  className,
}: BottomBarProps<Value>) {
  const tab = (item: BottomBarItem<Value>) => {
    const active = item.value === value;
    const content = (
      <>
        <span className="relative flex size-6 items-center justify-center [&_svg]:size-5.5">
          <span aria-hidden className="contents">
            {item.icon}
          </span>
          <TabCount badge={item.badge} />
        </span>
        <span className="max-w-full truncate">{item.label}</span>
      </>
    );
    const shared = {
      "aria-current": active ? ("page" as const) : undefined,
      "aria-label": tabName(item.label, item.badge),
      className:
        "bottom-bar-tab outline-none focus-visible:ring-2 focus-visible:ring-ring text-caption",
    };
    return item.opensMenu === true ? (
      <button
        key={item.value}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          onSelect(item.value, item.href);
        }}
        {...shared}
      >
        {content}
      </button>
    ) : (
      <a
        key={item.value}
        href={item.href}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          // Plain taps only: a modified click (a new tab) keeps the browser's own behaviour.
          if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          onSelect(item.value, item.href);
        }}
        {...shared}
      >
        {content}
      </a>
    );
  };
  return (
    <nav
      aria-label={label}
      data-bottom-bar
      data-hidden={hidden ? "" : undefined}
      inert={hidden}
      className={cn("bottom-bar", className)}
    >
      {items.map(tab)}
    </nav>
  );
}
