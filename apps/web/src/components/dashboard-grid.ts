// dashboard-grid.ts: where Home's shown cards go on the grid: rows no shown card holds closed up, the order a phone
// stacks them in, which is also the order they stand in the page for a screen reader, and each card's rows and columns.

import { CARD_SIZES, type CardPlace, type DashboardCard } from "@app/shared";
import { createContext, use } from "react";

/** The rows the grid gives the card being drawn; none outside it (the gallery), read as the card's starting height. */
export const CardRowsContext = createContext<number | undefined>(undefined);

/**
 * The rows a card has: what its layout gives it inside Home's grid, or its starting height elsewhere.
 *
 * @param card - The card asking.
 * @returns Its height in grid rows.
 */
export function useCardRows(card: DashboardCard): number {
  return use(CardRowsContext) ?? CARD_SIZES[card].initial.height;
}

/** The columns the grid gives the card being drawn; none outside it, read as the card's starting width (#1815). */
export const CardColumnsContext = createContext<number | undefined>(undefined);

/**
 * The columns a card has: what its layout gives it inside Home's grid, or its starting width elsewhere.
 *
 * @param card - The card asking.
 * @returns Its width in grid columns.
 */
export function useCardColumns(card: DashboardCard): number {
  return use(CardColumnsContext) ?? CARD_SIZES[card].initial.width;
}

/** One card for the grid: anything with its place. */
export interface Placed {
  readonly place: CardPlace;
}

/**
 * The cards with the rows none of them holds taken out, the rest moved up to close the gap. A layout can leave rows
 * empty once some of its cards don't show for this person or surface (the budget for a child, the photos card on a plan
 * without photos, the contributor's three), which would otherwise stand as a hole down Home.
 *
 * @param cards - The shown cards.
 * @returns The same cards, each moved up past the empty rows above it, its column and size as they were.
 */
export function closeEmptyRows<Card extends Placed>(cards: readonly Card[]): Card[] {
  const held = new Set<number>();
  for (const {
    place: { row: top, height },
  } of cards) {
    for (let row = top; row < top + height; row += 1) held.add(row);
  }
  const rows = [...held].sort((a, b) => a - b);
  // Each row's new number is its place among the held rows; a card starts on a held row, so it always has one.
  const moved = new Map(rows.map((row, index) => [row, index + 1]));
  return cards.map((card) => ({
    ...card,
    place: { ...card.place, row: moved.get(card.place.row) ?? card.place.row },
  }));
}

/**
 * The cards in reading order: by row, top to bottom, then by column, left to right (DASH-2). A phone stacks them so,
 * and the grid puts them in the page so, so the order read aloud follows the order seen.
 *
 * @param cards - The cards.
 * @returns A new list, in that order.
 */
export function inReadingOrder<Card extends Placed>(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => a.place.row - b.place.row || a.place.column - b.place.column);
}
