// column-tabs.tsx: the Chores screen's tabs on a phone (SPEC Section 8.5): one per column, each member's with their
// avatar and name and Anyone's last, over the chosen tab's column, which shows on its own.
"use client";

import type { MemberColor } from "@app/shared";
import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from "react";
import { MemberAvatar } from "@/components/member-avatar";
import type { FilterMember } from "@/components/member-filter-chips";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/** Anyone's tab: the key of Anyone's column, and the address's value for it. */
export const ANYONE_TAB = "anyone";

export interface ColumnTabsProps {
  /** Names the tab list for screen readers: "Whose chores". */
  readonly label: string;
  /** The members with a column, in the columns' order. */
  readonly members: readonly FilterMember[];
  /** Anyone's tab's name, after the members'; none leaves the tab out, as on a day without anyone's chores. */
  readonly anyoneLabel?: string;
  /** The tab chosen: a member's id, or {@link ANYONE_TAB}. */
  readonly value: string;
  /** Called with the tab chosen, by a press or as the arrow keys reach it. */
  readonly onValueChange: (value: string) => void;
  /** The chosen tab's column. */
  readonly children: ReactNode;
  /** The panel, which scrolls the column: the list a focus handoff watches. */
  readonly panelRef?: Ref<HTMLDivElement>;
  readonly className?: string;
}

/**
 * The tabs, in a row that scrolls sideways when they don't all fit, over the chosen tab's panel. A tab is a pill like
 * a person chip on To-dos (`Chip`): a member's has their small avatar and, once chosen, their colours inverted, their
 * ink as its fill and their pale fill as its text, the pair built for text; Anyone's has a star and is inked in the
 * text colour. The arrow keys move between the tabs and choose each as they reach it, since a column shows at once.
 * The panel is keyed by its tab, so another member's column starts at its top.
 *
 * Side effect: scrolls the row sideways to the chosen tab, so a member far along it sees their own tab chosen.
 *
 * @returns The tabs and the panel.
 */
export function ColumnTabs({
  label,
  members,
  anyoneLabel,
  value,
  onValueChange,
  children,
  panelRef,
  className,
}: ColumnTabsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only the row scrolls, sideways and no further than brings the chosen tab inside its padding, where its focus
    // ring shows: scrollIntoView would scroll the page to the row as well.
    const list = listRef.current;
    const chosen = list?.querySelector('[aria-selected="true"]');
    if (list === null || chosen === null || chosen === undefined) return;
    const row = list.getBoundingClientRect();
    const tab = chosen.getBoundingClientRect();
    const style = getComputedStyle(list);
    const start = row.left + Number.parseFloat(style.paddingLeft);
    const end = row.right - Number.parseFloat(style.paddingRight);
    if (tab.left < start) list.scrollBy({ left: tab.left - start });
    else if (tab.right > end) list.scrollBy({ left: tab.right - end });
  }, [value]);

  const tab = (key: string, name: string, leading: ReactNode, color: MemberColor | null) => (
    <TabsTrigger
      key={key}
      value={key}
      style={
        color === null
          ? undefined
          : ({
              "--tab-fill": `var(--member-${color}-fill)`,
              "--tab-ink": `var(--member-${color}-ink)`,
            } as CSSProperties)
      }
      // The stock trigger is a segment of a track; here it's a pill of its own at the chip's size, never squeezed,
      // its text in full ink (the stock's faded text falls below contrast), and the chosen look kept on hover.
      className={cn(
        "h-9 flex-none gap-2 rounded-full border-input bg-surface py-0 pr-3.5 pl-1 text-sm font-semibold text-text hover:bg-muted hover:text-text dark:text-text dark:hover:text-text",
        color === null
          ? "data-active:border-transparent data-active:bg-foreground data-active:text-background data-active:hover:bg-foreground data-active:hover:text-background dark:data-active:border-transparent dark:data-active:bg-foreground dark:data-active:text-background"
          : "data-active:border-(--tab-ink) data-active:bg-(--tab-ink) data-active:text-(--tab-fill) data-active:hover:bg-(--tab-ink) data-active:hover:text-(--tab-fill) dark:data-active:border-(--tab-ink) dark:data-active:bg-(--tab-ink) dark:data-active:text-(--tab-fill)",
      )}
    >
      {leading}
      {name}
    </TabsTrigger>
  );

  return (
    <Tabs
      value={value}
      onValueChange={(next: unknown) => {
        if (typeof next === "string" && next !== value) onValueChange(next);
      }}
      className={cn("min-h-0 flex-1 gap-3", className)}
    >
      {/* A row rather than the stock track: no fill, and as wide as the screen, scrolling sideways. Its padding, taken
          back by a negative margin, leaves room for a tab's focus ring inside the scrolling box, which clips; and it
          never shrinks, since a box that scrolls could otherwise give its height to the column under it. */}
      <TabsList
        ref={listRef}
        aria-label={label}
        activateOnFocus
        className="-m-1 w-auto shrink-0 justify-start gap-2 self-stretch overflow-x-auto rounded-none bg-transparent p-1 group-data-horizontal/tabs:h-auto"
      >
        {members.map((member) =>
          tab(
            member.id,
            member.name,
            <MemberAvatar
              name={member.name}
              color={member.color}
              emoji={member.avatarEmoji}
              buddy={member.buddyId ?? null}
              photoUrl={member.avatarUrl}
              size="sm"
              decorative
              className="data-[size=sm]:size-7"
            />,
            member.color,
          ),
        )}
        {anyoneLabel !== undefined &&
          tab(
            ANYONE_TAB,
            anyoneLabel,
            <span
              aria-hidden
              className="flex size-7 items-center justify-center rounded-full bg-surface-muted text-text-muted"
            >
              ★
            </span>,
            null,
          )}
      </TabsList>
      <TabsContent
        key={value}
        ref={panelRef}
        value={value}
        className="min-h-0 overflow-y-auto rounded-xl pb-2 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {children}
      </TabsContent>
    </Tabs>
  );
}
