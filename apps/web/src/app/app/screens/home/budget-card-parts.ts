// budget-card-parts.ts: which parts Home's This month card shows besides what's left to spend, chosen in the card's
// menu and kept on the device for each adult.

// BUD-6 (#2094; docs/decisions/2094-budget-card-parts.md). A per-device convenience, as the budget pages' chart choice
// is: kept in localStorage behind try/catch, so a private window or blocked storage shows the card as it starts, and a
// part this version doesn't know is ignored, one it adds later taking its own default.
"use client";

import { useState } from "react";

/** The parts the menu offers, in its order and the card's. */
export const CARD_PARTS = ["earned", "over", "balances", "lastEntry", "chart"] as const;

/** One of the parts. */
export type CardPart = (typeof CARD_PARTS)[number];

/** Whether each part shows. */
export type CardParts = Readonly<Record<CardPart, boolean>>;

/** How the card starts: everything it showed before the menu, and Earned off. */
export const DEFAULT_PARTS: CardParts = {
  earned: false,
  over: true,
  balances: true,
  lastEntry: true,
  chart: true,
};

/**
 * The storage key for an adult's choice, so two adults sharing a computer each keep their own.
 *
 * @param memberId - The adult.
 * @returns The key.
 */
const keyOf = (memberId: string) => `lantern.budget-card.${memberId}`;

/**
 * Reads a stored choice: each part's stored switch where it's a boolean, else its default.
 *
 * @param text - What storage holds, or null for nothing.
 * @returns The parts.
 */
export function partsFrom(text: string | null): CardParts {
  let stored: unknown = null;
  try {
    stored = text === null ? null : JSON.parse(text);
  } catch {
    // Not JSON: as if nothing were stored.
  }
  const given =
    typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  return Object.fromEntries(
    CARD_PARTS.map((part) => {
      const value = given[part];
      return [part, typeof value === "boolean" ? value : DEFAULT_PARTS[part]];
    }),
  ) as Record<CardPart, boolean>;
}

/**
 * An adult's stored choice.
 *
 * @param memberId - The adult.
 * @param storage - Where it's kept; the browser's localStorage by default.
 * @returns The parts, or the defaults when storage can't be read.
 */
export function readCardParts(memberId: string, storage?: Pick<Storage, "getItem">): CardParts {
  try {
    return partsFrom((storage ?? localStorage).getItem(keyOf(memberId)));
  } catch {
    return DEFAULT_PARTS;
  }
}

/**
 * Keeps an adult's choice, where storage allows.
 *
 * @param memberId - The adult.
 * @param parts - The choice.
 * @param storage - Where it's kept; the browser's localStorage by default.
 * Side effects: writes localStorage; a refusal is ignored.
 */
export function writeCardParts(
  memberId: string,
  parts: CardParts,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    (storage ?? localStorage).setItem(keyOf(memberId), JSON.stringify(parts));
  } catch {
    // Storage refused, as in a private window: the choice lasts for this visit only.
  }
}

/**
 * An adult's choice, remembered on the device.
 *
 * @param memberId - The adult.
 * @returns The parts and a setter for one part's switch, which keeps the choice too.
 */
export function useCardParts(memberId: string): [CardParts, (part: CardPart, on: boolean) => void] {
  const [parts, setParts] = useState(() => readCardParts(memberId));
  return [
    parts,
    (part, on) => {
      const next = { ...parts, [part]: on };
      setParts(next);
      writeCardParts(memberId, next);
    },
  ];
}
