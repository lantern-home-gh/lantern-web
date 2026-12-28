// list-picker.tsx: To-dos' ways to choose a list: the panel beside the to-dos where there is room, and a row of chips
// where there isn't. Both offer All to-dos first, then each to-do list with its open count.
"use client";

import type { MemberColor } from "@app/shared";
import type { MouseEvent, ReactNode } from "react";
import { Chip } from "@/components/chip";
import { CountPill } from "@/components/lists/count-pill";
import { cn } from "@/lib/utils";

/** A to-do list as the picker offers it. */
export interface PickerList {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly color: MemberColor;
  /** Its unchecked to-dos. */
  readonly count: number;
}

export interface ListPickerProps {
  /** The picker's accessible name. Not "Lists", which E2E tests find the Lists screen's chips by. */
  readonly label: string;
  /** All to-dos' own name. */
  readonly allLabel: string;
  /** Every list's open to-dos, for All to-dos. */
  readonly total: number;
  readonly lists: readonly PickerList[];
  /** The list the page is narrowed to, or null for All to-dos. */
  readonly openId: string | null;
  /** Called with a list's id, or null for All to-dos; the screen moves the address. */
  readonly onChoose: (id: string | null) => void;
  readonly className?: string;
}

export interface ListPanelProps extends ListPickerProps {
  /** The address of a list, or with null of All to-dos, so a link can open in a new tab. */
  readonly hrefOf: (id: string | null) => string;
}

/**
 * The panel: a `nav` of links, All to-dos first, then each list with its colour, icon, name, and count; the one the
 * page shows is marked `aria-current`. A plain click moves within the page; a modified one keeps the browser's own.
 *
 * @returns The panel.
 */
export function TodoListPanel({
  label,
  allLabel,
  total,
  lists,
  openId,
  onChoose,
  hrefOf,
  className,
}: ListPanelProps) {
  const entry = (id: string | null, body: ReactNode) => (
    <a
      key={id ?? "all"}
      href={hrefOf(id)}
      aria-current={openId === id ? "page" : undefined}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        onChoose(id);
      }}
      // shrink-0: a long panel scrolls, rather than squashing every link under its touch target.
      className="flex h-10 shrink-0 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold text-text hover:bg-surface-muted aria-[current=page]:bg-surface-muted aria-[current=page]:font-bold"
    >
      {body}
    </a>
  );
  return (
    <nav aria-label={label} className={cn("flex flex-col gap-0.5", className)}>
      {entry(
        null,
        <>
          <span className="min-w-0 flex-1 truncate">{allLabel}</span>
          <span className="text-xs font-bold text-text-muted tabular-nums">{total}</span>
        </>,
      )}
      {lists.map((list) =>
        entry(
          list.id,
          <>
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: `var(--member-${list.color}-accent)` }}
            />
            <span aria-hidden>{list.icon}</span>
            <span className="min-w-0 flex-1 truncate">{list.name}</span>
            <CountPill color={list.color} count={list.count} />
          </>,
        ),
      )}
    </nav>
  );
}

/**
 * The chips: a group that scrolls sideways, All to-dos first, then each list with its icon and count. Pressing the
 * pressed list's chip goes back to All to-dos.
 *
 * @returns The chip row.
 */
export function TodoListChips({
  label,
  allLabel,
  total,
  lists,
  openId,
  onChoose,
  className,
}: ListPickerProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex min-w-0 gap-2 overflow-x-auto pb-1", className)}
    >
      <Chip
        pressed={openId === null}
        onPressedChange={() => {
          onChoose(null);
        }}
      >
        {allLabel}
        {/* Muted only while off: pressed, the chip is inked, and the count takes its inverted text (#1393). */}
        <span
          className={cn("text-xs font-bold tabular-nums", openId !== null && "text-text-muted")}
        >
          {total}
        </span>
      </Chip>
      {lists.map((list) => (
        <Chip
          key={list.id}
          pressed={openId === list.id}
          onPressedChange={() => {
            onChoose(openId === list.id ? null : list.id);
          }}
          className="pl-3"
          leading={<span aria-hidden>{list.icon}</span>}
        >
          {list.name}
          <CountPill color={list.color} count={list.count} />
        </Chip>
      ))}
    </div>
  );
}
