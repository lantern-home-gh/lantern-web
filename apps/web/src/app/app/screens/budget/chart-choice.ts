// chart-choice.ts: which chart a budget page's category chart shows, Bar, Pie, or Sankey, remembered on the device for
// each page.

// BUD-6 (#1905; docs/decisions/1904-chart-switch.md). A per-device convenience in localStorage, read and written behind
// try/catch: a private window, blocked storage, or a stored value from elsewhere reads as Bar, and the page works the
// same without it.
"use client";

import { useState } from "react";

/** The charts the switch offers, in its order. */
export const CHART_KINDS = ["bar", "pie", "sankey"] as const;

/** One of the charts. */
export type ChartKind = (typeof CHART_KINDS)[number];

/** The pages that have the switch. */
export type ChartPage = "month" | "year";

/**
 * The storage key for a page's choice.
 *
 * @param page - The page.
 * @returns The key.
 */
const keyOf = (page: ChartPage) => `lantern.budget-chart.${page}`;

/**
 * A page's stored choice.
 *
 * @param page - The page.
 * @param storage - Where it's kept; the browser's localStorage by default.
 * @returns The choice, or Bar when none is stored, it isn't one of the three, or storage can't be read.
 */
export function readChartChoice(page: ChartPage, storage?: Pick<Storage, "getItem">): ChartKind {
  try {
    const stored = (storage ?? localStorage).getItem(keyOf(page));
    return CHART_KINDS.find((kind) => kind === stored) ?? "bar";
  } catch {
    return "bar";
  }
}

/**
 * Keeps a page's choice, where storage allows.
 *
 * @param page - The page.
 * @param kind - The choice.
 * @param storage - Where it's kept; the browser's localStorage by default.
 * Side effects: writes localStorage; a refusal is ignored.
 */
export function writeChartChoice(
  page: ChartPage,
  kind: ChartKind,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    (storage ?? localStorage).setItem(keyOf(page), kind);
  } catch {
    // Storage refused, as in a private window: the choice lasts for this visit only.
  }
}

/**
 * A page's choice, remembered on the device.
 *
 * @param page - The page.
 * @returns The choice and its setter, which keeps it too.
 */
export function useChartChoice(page: ChartPage): [ChartKind, (kind: ChartKind) => void] {
  const [kind, setKind] = useState(() => readChartChoice(page));
  return [
    kind,
    (next) => {
      setKind(next);
      writeChartChoice(page, next);
    },
  ];
}
