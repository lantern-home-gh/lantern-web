// screensaver-cards-choice.ts: the screensaver's dashboard cards worked out: what's left of today's agenda, which of
// the chosen cards have something to say, and which one is on screen.

import type { Occurrence, ScreensaverCard, Temporal } from "@app/shared";
import { isOver, onDay } from "@/components/calendar/agenda";

/** One line of a card: a lead such as a time or an emoji, or none, and its text. */
export interface SaverCardLine {
  readonly lead: string | null;
  readonly text: string;
}

/** A run of a card's lines under a small heading ("Countdowns", "To-dos"). */
export interface SaverCardGroup {
  readonly title: string;
  readonly lines: readonly SaverCardLine[];
}

/** A card as the corner draws it: its kind and its groups, none empty. */
export interface SaverCard {
  readonly kind: ScreensaverCard;
  readonly groups: readonly SaverCardGroup[];
}

/** The most lines a group shows: a corner read from across the room, not a list. */
export const SAVER_CARD_LINES = 3;

/**
 * What's left of today's agenda: the day's all-day occurrences and its timed ones not over yet, in the day's order,
 * the first few.
 *
 * @param occurrences - The agenda's occurrences (`agendaOccurrences`).
 * @param today - Today, by the household's clock.
 * @param now - Now.
 * @param timeZone - The household's zone, which cuts the day.
 * @returns At most {@link SAVER_CARD_LINES} occurrences.
 */
export function agendaLeft(
  occurrences: readonly Occurrence[],
  today: Temporal.PlainDate,
  now: Temporal.Instant,
  timeZone: string,
): Occurrence[] {
  return onDay(occurrences, today, timeZone)
    .filter((occurrence) => !isOver(occurrence, now))
    .slice(0, SAVER_CARD_LINES);
}

/**
 * The cards to show in turn: those chosen, in the cards' own order, that have something to say. A card is a group of
 * lines or more, each group trimmed to {@link SAVER_CARD_LINES} lines; an empty group is left out, and a card left with
 * none is skipped.
 *
 * @param chosen - The cards the display's settings choose.
 * @param groups - Each card's groups, as its readers found them.
 * @returns The cards.
 */
export function shownCards(
  chosen: readonly ScreensaverCard[],
  groups: Readonly<Record<ScreensaverCard, readonly SaverCardGroup[]>>,
): SaverCard[] {
  return chosen.flatMap((kind) => {
    const kept = groups[kind]
      .filter((group) => group.lines.length > 0)
      .map((group) => ({ ...group, lines: group.lines.slice(0, SAVER_CARD_LINES) }));
    return kept.length === 0 ? [] : [{ kind, groups: kept }];
  });
}

/**
 * The card on screen at a step: each in turn, round again after the last.
 *
 * @param cards - The cards shown.
 * @param step - How many turns have passed.
 * @returns The card, or undefined with none.
 */
export function cardAt<Card>(cards: readonly Card[], step: number): Card | undefined {
  return cards.length === 0 ? undefined : cards[step % cards.length];
}

/**
 * What a card shows, as text: its kind, then each group's title and its lines. The corner crossfades when it changes,
 * so a card whose lines change while it shows fades to its new self, and one that says the same stays put.
 *
 * @param card - The card.
 * @returns Its key: a title has no tab, and a line always does, so no two cards that look different share one.
 */
export function cardKey(card: SaverCard): string {
  return [
    card.kind,
    ...card.groups.flatMap((group) => [
      group.title,
      ...group.lines.map((line) => `${line.lead ?? ""}\t${line.text}`),
    ]),
  ].join("\n");
}
