// icons.ts: the icons a budget category can show beside its name, by key; the web draws each from Lucide, and the
// starter categories' old emojis map onto them.

import * as z from "zod";

/**
 * The keys, in the order the picker lists them: money in, then the household's usual spending. Each names a Lucide
 * icon the web maps it to (components/budget/category-icon.tsx).
 */
export const BUDGET_ICONS = [
  "briefcase",
  "wrench",
  "trending-up",
  "gift",
  "piggy-bank",
  "plus",
  "house",
  "lightbulb",
  "wifi",
  "smartphone",
  "shopping-cart",
  "utensils",
  "coffee",
  "bus",
  "car",
  "fuel",
  "plane",
  "stethoscope",
  "pill",
  "credit-card",
  "landmark",
  "shopping-bag",
  "shirt",
  "repeat",
  "tv",
  "gamepad",
  "music",
  "dumbbell",
  "sparkles",
  "baby",
  "graduation-cap",
  "paw-print",
  "heart",
  "hammer",
  "receipt",
  "package",
  "tag",
] as const;

export type BudgetIcon = (typeof BUDGET_ICONS)[number];

export const budgetIconSchema = z.enum(BUDGET_ICONS);

/** The icon for a category that has none: a plain tag. */
export const DEFAULT_BUDGET_ICON: BudgetIcon = "tag";

/**
 * The starter categories' emojis, as the icons that replace them (#1721), for the migration's backfill and anything
 * else still holding an emoji. Kept in step with the migration `budget_category_icons`.
 */
export const EMOJI_ICONS: Readonly<Record<string, BudgetIcon>> = {
  "💼": "briefcase",
  "🧰": "wrench",
  "📈": "trending-up",
  "🎁": "gift",
  "➕": "plus",
  "🏠": "house",
  "💡": "lightbulb",
  "📶": "wifi",
  "🛒": "shopping-cart",
  "🚌": "bus",
  "🚗": "car",
  "🩺": "stethoscope",
  "💳": "credit-card",
  "🍽️": "utensils",
  "🛍️": "shopping-bag",
  "🔁": "repeat",
  "🧴": "sparkles",
  "💝": "heart",
  "✈️": "plane",
  "📦": "package",
};
