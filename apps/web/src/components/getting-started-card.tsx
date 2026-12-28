// getting-started-card.tsx: the Getting started card on Home: a person's first steps as rows that each open the screen
// where the step is done, ticked as the household does them, with Hide, and a word of thanks once every one is done.

// The caller words everything and works out the rows, so this only lays them out.
"use client";

import { CircleCheckIcon, CircleIcon, type LucideIcon } from "lucide-react";
import { useState, type Ref } from "react";
import { Celebration } from "@/components/celebration";
import { DashboardCard } from "@/components/dashboard";
import { NavList, NavRow } from "@/components/nav-row";
import { Button } from "@/components/ui/button";

/** A first step as the card shows it. */
export interface GettingStartedStep {
  /** Stays the same for the step, such as its id. */
  readonly key: string;
  readonly title: string;
  /** The step's sentence, shown until it's done. */
  readonly description: string;
  /** The step's own icon, beside its title. */
  readonly icon: LucideIcon;
  readonly done: boolean;
  /** The screen where the step is done; the row is a link to it. */
  readonly href?: string;
  /**
   * Without `href`: what the row does as a button, given the row, such as opening a dialog that gives the focus back to
   * it as it closes.
   */
  readonly onSelect?: (row: HTMLElement) => void;
}

export interface GettingStartedCardProps {
  /** "Getting started". */
  readonly title: string;
  /** "1 of 3 done". */
  readonly detail: string;
  /** In order; the all-done state replaces them once every one is done. */
  readonly steps: readonly GettingStartedStep[];
  readonly labels: {
    /** Hide's visible word: "Hide". */
    readonly hide: string;
    /** Hide's name, holding its visible word: "Hide Getting started". */
    readonly hideName: string;
    /** Ends a row's name while the step is still to do, for screen readers alone: "To do". */
    readonly toDo: string;
    /** A done row's description, which also ends its name: "Done". */
    readonly done: string;
    readonly allDoneTitle: string;
    readonly allDoneText: string;
    readonly close: string;
  };
  /** Follows a row's link in place; a modified click keeps the browser's own behaviour. */
  readonly onNavigate: (href: string) => void;
  /** Hides the card, until it's brought back from More. */
  readonly onHide: () => void;
  /** Closes the card once every step is done. */
  readonly onClose: () => void;
  /** Takes the card's heading, which can then take the focus (see `DashboardCard`). */
  readonly headingRef?: Ref<HTMLHeadingElement>;
}

/**
 * The Getting started card: a `DashboardCard` with Hide at the end of its title's row, then a row per step, or once
 * every one is done, "You're all set" with stars and Close.
 *
 * A row's state is in its words as well as its icon, so colour is never the only sign: a done row says Done, and an
 * open one's name ends with To do. Done rows stay links at full strength, so a person can go back and add more.
 *
 * @param props - The words, the steps, and what Hide, Close, and the rows do.
 * @param props.title - The card's title, which also names its list.
 * @param props.detail - How many steps are done, after the title.
 * @param props.steps - The rows: links, or buttons for steps with `onSelect`.
 * @param props.labels - Hide's word and name, the rows' states, and the all-done state's words.
 * @param props.onNavigate - Follows a row.
 * @param props.onHide - Hide's press.
 * @param props.onClose - Close's press, once all are done.
 * @param props.headingRef - Given, the heading takes it and can take the focus.
 * @returns The card.
 */
export function GettingStartedCard({
  title,
  detail,
  steps,
  labels,
  onNavigate,
  onHide,
  onClose,
  headingRef,
}: GettingStartedCardProps) {
  const allDone = steps.every((step) => step.done);
  return (
    <DashboardCard
      title={title}
      detail={detail}
      headingRef={headingRef}
      aside={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={labels.hideName}
          onClick={onHide}
        >
          {labels.hide}
        </Button>
      }
    >
      {allDone ? (
        <AllDone
          title={labels.allDoneTitle}
          text={labels.allDoneText}
          close={labels.close}
          onClose={onClose}
        />
      ) : (
        // NOTE: NavRow clamps a sentence to two lines, which a dashboard column (20 rem at the least) would cut
        // mid-sentence, and lays a title out as a flex row; here both are text that wraps, the step's icon inline.
        <NavList
          aria-label={title}
          className="**:data-[slot=item-description]:line-clamp-none **:data-[slot=item-title]:line-clamp-none"
        >
          {steps.map((step) => (
            <NavRow
              key={step.key}
              href={step.href}
              onNavigate={onNavigate}
              onClick={
                step.onSelect === undefined
                  ? undefined
                  : (event) => {
                      step.onSelect?.(event.currentTarget);
                    }
              }
              leading={
                step.done ? (
                  <CircleCheckIcon className="text-primary" />
                ) : (
                  <CircleIcon className="text-text-muted" />
                )
              }
              description={
                step.done ? (
                  labels.done
                ) : (
                  <>
                    {step.description}
                    <span className="sr-only"> {labels.toDo}</span>
                  </>
                )
              }
            >
              <step.icon
                aria-hidden
                className="me-1.5 inline size-4 align-[-0.125em] text-text-muted"
              />
              {step.title}
            </NavRow>
          ))}
        </NavList>
      )}
    </DashboardCard>
  );
}

/**
 * Every step done: a status that says so, over stars that play once as it appears (a still glow under reduced
 * motion), and Close.
 *
 * @param props - The words and Close.
 * @param props.title - "You're all set".
 * @param props.text - The sentence under it.
 * @param props.close - Close's label.
 * @param props.onClose - Close's press.
 * @returns The block.
 */
function AllDone({
  title,
  text,
  close,
  onClose,
}: {
  readonly title: string;
  readonly text: string;
  readonly close: string;
  readonly onClose: () => void;
}) {
  const [celebrating, setCelebrating] = useState(true);
  return (
    <div
      role="status"
      className="relative flex flex-col items-start gap-3 rounded-card border border-border p-4"
    >
      {celebrating && (
        <Celebration
          kind="stars"
          onDone={() => {
            setCelebrating(false);
          }}
        />
      )}
      <div className="flex flex-col gap-1">
        <p className="text-body font-bold">{title}</p>
        <p className="text-body text-text-muted">{text}</p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onClose}>
        {close}
      </Button>
    </div>
  );
}
