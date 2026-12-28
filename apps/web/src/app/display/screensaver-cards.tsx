// screensaver-cards.tsx: the screensaver's other corner: the display's chosen dashboard cards, one at a time, read
// from what the shell keeps warm, for the display's members and the header's chips, as its screens are.
"use client";

import type { ScreensaverCard } from "@app/shared";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Crossfade } from "@/components/crossfade";
import { SAVER_CARD_FADE_MS, ScreensaverCardView } from "@/components/photos/screensaver-card";
import { useListBoardView } from "@/lib/offline-lists";
import { useHousehold, useOccurrences } from "@/lib/queries";
import { titleOf, useTodaysMeals } from "@/lib/todays-meals";
import { useCountdownText, useHeaderCountdowns } from "@/lib/use-countdowns";
import { useNow } from "@/lib/use-now";
import { MEMBERS_PARAM, readVisible } from "../app/header";
import { agendaOccurrences, agendaRange } from "../app/screens/home/agenda";
import { headerMeal, shownMembers } from "./meals-choice";
import {
  agendaLeft,
  cardAt,
  cardKey,
  shownCards,
  type SaverCardGroup,
  type SaverCardLine,
} from "./screensaver-cards-choice";
import { todaysTodos } from "./todos-choice";

export interface ScreensaverCardsProps {
  /** The cards the display's settings choose, in their order. */
  readonly kinds: readonly ScreensaverCard[];
  /** The members the display shows (DSP-2); null for everyone. */
  readonly memberIds: readonly string[] | null;
  /** How long each card stays: two photos' time. */
  readonly turnMs: number;
}

/**
 * A step that moves on every `ms`, from 0 when it mounts.
 *
 * @param ms - The time between steps.
 * @returns The step.
 *
 * Side effects: a timer.
 */
function useStep(ms: number): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setStep((current) => current + 1);
    }, ms);
    return () => {
      clearInterval(timer);
    };
  }, [ms]);
  return step;
}

/**
 * The corner: the card whose turn it is, fading in over the one before as that fades out (#1203), both at the corner's
 * foot. A card whose lines change while it shows crossfades to its new self, and one that empties fades away (#1643);
 * one card alone stays put while it says the same. Nothing while no chosen card has anything to say. The corner gives
 * it what the clock and date leave, and a line longer than that is cut short, clipped at its column's edge (#1647).
 *
 * @param props - The cards chosen, whose they are, and how long each stays.
 * @param props.kinds - The cards chosen, in order.
 * @param props.memberIds - The members the display shows; null for everyone.
 * @param props.turnMs - How long each card stays.
 * @returns The card, or nothing.
 */
export function ScreensaverCards({ kinds, memberIds, turnMs }: ScreensaverCardsProps) {
  const t = useTranslations("display.screensaver.cards");
  const calendarText = useTranslations("app.calendar");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const household = useHousehold();
  const now = useNow(timeZone);
  const today = now.toPlainDate();
  const chips = readVisible(useSearchParams().get(MEMBERS_PARAM));
  const step = useStep(turnMs);

  // What's left of today's agenda, timed events by their start.
  const occurrences = useOccurrences(agendaRange(today, timeZone));
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: household.data?.timeFormat === "h24" ? "h23" : "h12",
    timeZone,
  });
  const agenda: SaverCardLine[] = agendaLeft(
    agendaOccurrences(
      occurrences.data ?? [],
      memberIds === null ? null : new Set(memberIds),
      chips,
    ),
    today,
    now.toInstant(),
    timeZone,
  ).map((occurrence) => ({
    lead: occurrence.when.allDay
      ? t("allDay")
      : time.format(occurrence.when.start.epochMilliseconds),
    // A birthday arrives with the member's name as its title (MEM-3): the label is the client's to word.
    text:
      occurrence.source === "birthday"
        ? calendarText("birthdayOf", { name: occurrence.title })
        : occurrence.title,
  }));

  // Tonight's dinner, or the day's next meal by slot, as the header's chip names it.
  const { meals, nameOf } = useTodaysMeals(memberIds);
  const meal = headerMeal(meals);

  // The nearest countdowns marked for displays, then the to-dos due today and overdue.
  const countdowns = useHeaderCountdowns({ display: true, memberIds });
  const countdownText = useCountdownText();
  const { lists } = useListBoardView();
  const todos = todaysTodos(
    lists ?? [],
    now.toPlainDateTime(),
    shownMembers(memberIds, chips),
  ).flatMap((section) => section.items.map((todo) => ({ lead: null, text: todo.text })));

  const groups: Record<ScreensaverCard, SaverCardGroup[]> = {
    agenda: [{ title: t("today"), lines: agenda }],
    meal:
      meal === null
        ? []
        : [
            {
              title: meal.tonight ? t("tonight") : nameOf(meal.slot),
              lines: meal.entries.map((entry) => ({ lead: null, text: titleOf(entry) })),
            },
          ],
    countdowns: [
      {
        title: t("countdowns"),
        lines: countdowns.map((countdown) => ({
          lead: countdown.emoji ?? "⏳",
          text: countdownText(countdown),
        })),
      },
      { title: t("todos"), lines: todos },
    ],
  };
  const card = cardAt(shownCards(kinds, groups), step);
  return (
    <Crossfade
      id={card === undefined ? "" : cardKey(card)}
      ms={SAVER_CARD_FADE_MS}
      className="min-w-0 items-end justify-items-end overflow-hidden"
    >
      {card !== undefined && <ScreensaverCardView card={card} />}
    </Crossfade>
  );
}
