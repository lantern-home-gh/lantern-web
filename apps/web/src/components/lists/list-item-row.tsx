// list-item-row.tsx: one item on a list: a large round check in the list's colour, the text with its note and
// amount, its due day, its list's name among other lists' to-dos, its one store, its comments, who it's for, and its menu.
"use client";

import { MEMBER_PALETTE_LIGHT, avatarInitialColor, type MemberColor } from "@app/shared";
import { CheckIcon, MessageCircleIcon, StoreIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { CheckBurst } from "@/components/check-burst";
import { useHold } from "@/lib/hold";
import { Amount } from "@/components/amount";
import { MemberAvatar } from "@/components/member-avatar";
import { AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn, pendingOutline } from "@/lib/utils";
import { rowAvatars, type RowPerson } from "./row-people";

export interface ListItemRowProps {
  readonly text: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  /** The list's colour, for the check. */
  readonly color: MemberColor;
  /** The quantity as text, such as "2 litres"; empty or absent for none. */
  readonly amount?: string;
  /** The recipes it came from (MEAL-4), such as "from Tacos +1". */
  readonly from?: string;
  /** The one store a grocery item is for (LST-9), by name. */
  readonly store?: string;
  /** Its list's name, where to-dos from several lists stand together (LST-8); it also describes the check. */
  readonly list?: string;
  /** A to-do's due day as its chip words it ("Today 18:30"), and whether it is overdue (LST-8). */
  readonly due?: { readonly text: string; readonly overdue: boolean } | null;
  /** A to-do's or grocery item's note, shown on one line under its text. */
  readonly note?: string | null;
  /** Who the item is for: one person, or several on a to-do (LST-8). */
  readonly assignees?: readonly RowPerson[];
  readonly pending?: boolean;
  readonly disabled?: boolean;
  /** The item's menu button, at the row's end. */
  readonly menu?: ReactNode;
  /** A drag handle, before the check. */
  readonly handle?: ReactNode;
  /** Pops the check and bursts stars from it as it is checked: a to-do's (#693), not a grocery item's. */
  readonly burst?: boolean;
  /**
   * What holding the check does: a to-do's chooses who did it (#702). While held, a ring fills around the check; a
   * check that the hold's choice makes then bursts as a tap's does.
   */
  readonly onHold?: () => void;
  /** Who checked a done to-do and when ("Sam, 7:15 PM"), under its text. */
  readonly doneBy?: string | null;
  /** Its comments (LST-13), when it has any: how many, the button's name, and what opens them. */
  readonly comments?: {
    readonly count: number;
    readonly label: string;
    readonly onOpen: () => void;
  };
}

/**
 * An item row. The check is a `role="checkbox"` named by the item's text, with a hit area larger than its 24 px
 * circle (`data-slot="touch"`, so 56 px on the display); a checked item is struck through and muted, so the colour
 * isn't the only sign. With `onHold`, holding the check for half a second runs it instead, while a ring fills around the
 * check (#702). A to-do's due chip is muted, or coral and led by "Overdue" when it is; its note sits under the
 * text in muted caption. Its list's name, when given, is the check's description, so two to-dos with the same text on
 * different lists can be told apart. The row is a size container: under 25rem (a phone's), the due day, the list, the
 * recipes, and the store sit under the text instead of beside it, so the text isn't cut to a few letters. Each is
 * rendered once, so a screen reader and a test find one. Its people's avatars overlap at the end, three at most: past
 * that, two and a "+N" named for the rest. An item with comments has their count before its people, a button that
 * opens them.
 */
export function ListItemRow({
  text,
  checked,
  onCheckedChange,
  color,
  amount,
  from,
  store,
  list,
  due,
  note,
  assignees = [],
  pending = false,
  disabled,
  menu,
  handle,
  burst = false,
  onHold,
  doneBy = null,
  comments,
}: ListItemRowProps) {
  const listId = useId();
  // Each press that checks a to-do pops its check and bursts stars from it (#693); the count keys both, to replay,
  // each with a prefix of its own: siblings sharing a key kept every earlier burst, a ring of stars a press (#1407).
  const [bursts, setBursts] = useState(0);
  // A hold arms the burst for the check its choice makes, which arrives later, as `checked` turning true.
  const [armed, setArmed] = useState(false);
  const [seenChecked, setSeenChecked] = useState(checked);
  if (checked !== seenChecked) {
    setSeenChecked(checked);
    if (checked && armed) {
      setArmed(false);
      setBursts(bursts + 1);
    }
  }
  const press = useHold(
    onHold === undefined
      ? undefined
      : () => {
          if (burst && !checked) setArmed(true);
          onHold();
        },
    () => {
      setArmed(false);
      if (burst && !checked) setBursts(bursts + 1);
      onCheckedChange(!checked);
    },
  );
  const t = useTranslations("app.lists.item");
  const locale = useLocale();
  const { shown, rest } = rowAvatars(assignees);
  return (
    <div
      data-pending={pending ? "" : undefined}
      className={cn(
        "@container flex min-h-10 items-center gap-1.5 rounded-lg pr-1",
        pendingOutline(pending),
      )}
    >
      {handle}
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={text}
        aria-describedby={list === undefined ? undefined : listId}
        data-slot="touch"
        disabled={disabled}
        {...press.handlers}
        className="relative flex size-9 shrink-0 touch-manipulation items-center justify-center rounded-full select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
      >
        {press.holding && (
          <svg
            aria-hidden
            viewBox="0 0 36 36"
            className="pointer-events-none absolute inset-0 size-full -rotate-90"
          >
            <circle
              cx="18"
              cy="18"
              r="16"
              fill="none"
              stroke={`var(--member-${color}-accent)`}
              strokeWidth="3"
              strokeLinecap="round"
              pathLength={100}
              className="animate-hold-ring"
            />
          </svg>
        )}
        {bursts > 0 && (
          <CheckBurst
            key={`burst-${String(bursts)}`}
            hue={`var(--member-${color}-accent)`}
            reach={1.25}
          />
        )}
        <span
          key={`check-${String(bursts)}`}
          aria-hidden
          className={cn(
            "flex size-6 items-center justify-center rounded-full border-2",
            bursts > 0 && "animate-check-pop",
          )}
          style={{
            borderColor: `var(--member-${color}-accent)`,
            backgroundColor: checked ? `var(--member-${color}-accent)` : undefined,
            // The check takes the glyph colour the member avatars use on the same accent.
            color: avatarInitialColor(MEMBER_PALETTE_LIGHT[color]),
          }}
        >
          {checked && <CheckIcon className="size-4" strokeWidth={3.5} />}
        </span>
      </button>
      {/* The text, its note, and the captions (a to-do's due day, its list among other lists' to-dos, the recipes it
          came from, its one store). On a narrow row (a phone's) the captions sit under the text, so the text keeps its
          room; on a wider one this column dissolves (`display: contents`) and they take the row's end, after the
          spacer, by their order. */}
      <span className="flex min-w-0 flex-col @min-[25rem]:contents">
        <span className="flex min-w-0 flex-col">
          <span
            className={cn(
              "truncate text-sm font-semibold",
              checked && "font-normal text-text-muted line-through",
            )}
          >
            {text}
          </span>
          {checked && doneBy !== null && (
            <span className="truncate text-xs text-text-muted">{doneBy}</span>
          )}
          {note !== undefined && note !== null && (
            <span className="truncate text-xs text-text-muted">{note}</span>
          )}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5 empty:hidden @min-[25rem]:order-1 @min-[25rem]:flex-nowrap @min-[25rem]:gap-1.5 @min-[25rem]:pt-0">
          {due !== undefined && due !== null && (
            <span
              className={cn(
                "rounded-pill px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums",
                due.overdue
                  ? "bg-member-coral-fill text-member-coral-ink"
                  : "bg-surface-muted text-text-muted",
              )}
            >
              {due.text}
            </span>
          )}
          {list !== undefined && (
            <span id={listId} className="truncate text-xs text-text-muted @min-[25rem]:max-w-32">
              {list}
            </span>
          )}
          {from !== undefined && (
            <span className="truncate text-xs text-text-muted @min-[25rem]:max-w-32">{from}</span>
          )}
          {store !== undefined && (
            <span className="flex items-center gap-1 text-xs text-text-muted @min-[25rem]:max-w-32">
              <StoreIcon aria-hidden className="size-3 shrink-0" />
              <span className="truncate">{store}</span>
            </span>
          )}
        </span>
      </span>
      {/* The amount beside the name as its own piece, not after the recipes it came from (#413). A row item, so its
          width counts and the name truncates first; the spacer then keeps the rest at the row's end. */}
      {amount !== undefined && (
        <Amount
          text={amount}
          variant="pill"
          className={checked ? "text-text-muted line-through" : undefined}
        />
      )}
      <span aria-hidden className="flex-1" />
      {comments !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={comments.label}
          onClick={comments.onOpen}
          className="order-2 shrink-0 gap-1 px-2 text-text-muted tabular-nums"
        >
          <MessageCircleIcon />
          {comments.count}
        </Button>
      )}
      {/* After the captions on a wide row, which come by their order. */}
      {shown.length > 0 && (
        <AvatarGroup className="order-2 shrink-0">
          {shown.map((person) => (
            <MemberAvatar
              key={person.id}
              size="sm"
              name={person.name}
              color={person.color}
              emoji={person.emoji}
              photoUrl={person.photoUrl}
              buddy={person.buddy}
            />
          ))}
          {rest.length > 0 && (
            <AvatarGroupCount
              role="img"
              aria-label={new Intl.ListFormat(locale, { type: "conjunction" }).format(
                rest.map((person) => person.name),
              )}
              className="text-xs font-semibold"
            >
              <span aria-hidden>{t("morePeople", { count: rest.length })}</span>
            </AvatarGroupCount>
          )}
        </AvatarGroup>
      )}
      {menu !== undefined && <span className="order-2 flex">{menu}</span>}
    </div>
  );
}
