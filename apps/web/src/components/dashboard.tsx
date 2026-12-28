// dashboard.tsx: Home's grid and its cards (SPEC Section 8.3): each card a titled section whose title opens its module's
// screen, holding what the module shows today, at the place and size its layout gives it.
"use client";

import type { CardPlace } from "@app/shared";
import { ChevronRightIcon } from "lucide-react";
import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { navigate, type Surface } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import {
  CardColumnsContext,
  CardRowsContext,
  closeEmptyRows,
  inReadingOrder,
} from "./dashboard-grid";

/** A card in the grid: what it shows, its place on the grid, and a key that stays the same wherever it stands. */
export interface GridCard {
  readonly key: string;
  readonly node: ReactNode;
  readonly place: CardPlace;
}

/**
 * Home's cards where their layout puts them (DASH-2, #1799): on a 12-column grid with rows of a fixed height, each card
 * spanning its place and fitting its content to it, from 48rem of Home's own width in the app and in landscape on a
 * display; narrower, and on a display in portrait, one column in reading order, each card its natural height. The rows
 * no shown card holds are closed up first (`closeEmptyRows`). The scale sizes it all together: see `.home-grid` in
 * globals.css, where the rules live, since which of the two shows is the grid's own width or the display's
 * orientation, never something the page reads.
 *
 * The cards stand in the page in reading order, so a screen reader reads them as they're seen; the grid places each
 * one by its column and row whatever its place in the page. Each card learns its rows and columns (`CardRowsContext`,
 * `CardColumnsContext`), to show as
 * much as fits them.
 *
 * @param props - The surface, the cards, and the scale.
 * @param props.surface - The app, or a display; the app by default.
 * @param props.cards - The shown cards, each with its place.
 * @param props.scale - Home's scale in percent, 75 to 150; 100 by default.
 */
export function DashboardGrid({
  surface = "app",
  cards,
  scale = 100,
}: {
  readonly surface?: Surface;
  readonly cards: readonly GridCard[];
  readonly scale?: number;
}) {
  return (
    <div
      className="home-grid"
      data-grid={surface}
      style={{ "--home-scale": scale / 100 } as CSSProperties}
    >
      <div className="home-cards">
        {inReadingOrder(closeEmptyRows(cards)).map(({ key, node, place }) => (
          <div
            key={key}
            className="home-cell min-w-0"
            style={
              {
                "--home-column": place.column,
                "--home-row": place.row,
                "--home-width": place.width,
                "--home-height": place.height,
              } as CSSProperties
            }
          >
            <CardColumnsContext value={place.width}>
              <CardRowsContext value={place.height}>{node}</CardRowsContext>
            </CardColumnsContext>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Whether Home draws its grid rather than stacking its cards: what the CSS decided (`.home-grid`, by Home's own width
 * and a display's orientation), read from the cards' container as it resizes, so the editor opens only where the grid
 * it edits is there.
 *
 * NOTE: read in a layout effect, through the observer's first report, so the first paint already knows; the element
 * comes through a callback ref, so a grid drawn after the first render (once the layout is read) is measured too.
 *
 * @returns A ref for an element holding a `DashboardGrid`, and whether its cards stand on the grid (false until
 *   measured).
 */
export function useGridShown(): readonly [(element: HTMLElement | null) => void, boolean] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => {
      const cards = element.querySelector(".home-cards");
      setShown(cards !== null && getComputedStyle(cards).display === "grid");
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [element]);
  return [setElement, shown];
}

export interface DashboardCardProps {
  readonly title: string;
  /** A few words after the title: a count, or what the card holds ("today and overdue"). */
  readonly detail?: string;
  /** The screen the title opens; none where the surface has no such screen (a display's countdowns, DASH-1). */
  readonly href?: string | null;
  /** Something at the end of the title's row, such as today's weather. */
  readonly aside?: ReactNode;
  /** What the card shows; its module says so briefly when it has nothing today (DASH-1). */
  readonly children?: ReactNode;
  /** Its content runs to the card's edges under the title's row, the card's corners clipping it: a photo (#713). */
  readonly bleed?: boolean;
  /**
   * Given, the title's heading takes it and can take the focus (`tabIndex={-1}`), for a card the page moves the focus
   * to, such as Getting started after the welcome (SET-7).
   */
  readonly headingRef?: Ref<HTMLHeadingElement>;
}

/** A card on Home: a region named by its title, which opens the card's screen when it has one. */
export function DashboardCard({
  title,
  detail,
  href = null,
  aside,
  children,
  bleed = false,
  headingRef,
}: DashboardCardProps) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-card border border-border bg-surface p-4",
        bleed && "pb-0",
      )}
    >
      <div className="flex items-center gap-2">
        <h2
          ref={headingRef}
          tabIndex={headingRef === undefined ? undefined : -1}
          className={cn(
            "flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-title",
            // Focused from a script, it shows the accent's full-strength ring only where the browser shows focus.
            headingRef !== undefined &&
              "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          {href === null ? (
            title
          ) : (
            <a
              href={href}
              // A link without a border draws its own focus ring, so the accent at full strength (docs/design.md,
              // Focus): the half-strength ring belongs with Maia's solid border-ring on a bordered control.
              className="inline-flex items-center gap-1 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                // A modified click (a new tab) keeps the browser's own behaviour.
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                navigate(href);
              }}
            >
              {title}
              <ChevronRightIcon aria-hidden className="size-4 self-center text-text-muted" />
            </a>
          )}
          {detail !== undefined && (
            <span className="text-body font-semibold text-text-muted">{detail}</span>
          )}
        </h2>
        {aside}
      </div>
      {/* On Home's grid the body fills the card's box and keeps inside it (`.home-body`, `.home-bleed`); elsewhere it's
          its natural height. */}
      {bleed ? (
        <div className="home-bleed -mx-4 flex flex-col">{children}</div>
      ) : (
        <div className="home-body flex min-w-0 flex-col gap-2.5">{children}</div>
      )}
    </section>
  );
}
