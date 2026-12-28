// starters.ts: the budget's starter categories, made once, the first time an admin turns the budget on.

// They're a budget spreadsheet template's generic categories (docs/decisions/1222-budget.md), written in English like
// the rest of the app's starter data; adults rename, reorder, add, and archive them afterwards.

import type { BudgetCategoryKind, BudgetIcon } from "@app/shared";
import type { Tx } from "../db";

/** The starter set, in each kind's order. */
export const STARTER_CATEGORIES: readonly {
  readonly kind: BudgetCategoryKind;
  readonly name: string;
  readonly emoji: string;
  readonly icon: BudgetIcon;
  /** Left out of the charts that compare categories (#1820): only rent or a mortgage, which dwarfs the rest. */
  readonly inCharts?: false;
}[] = [
  { kind: "income", name: "Salary or wages", emoji: "💼", icon: "briefcase" },
  { kind: "income", name: "Side income", emoji: "🧰", icon: "wrench" },
  { kind: "income", name: "Investment income", emoji: "📈", icon: "trending-up" },
  { kind: "income", name: "Gifts received", emoji: "🎁", icon: "gift" },
  { kind: "income", name: "Other income", emoji: "➕", icon: "plus" },
  { kind: "expense", name: "Rent or mortgage", emoji: "🏠", icon: "house", inCharts: false },
  { kind: "expense", name: "Utilities", emoji: "💡", icon: "lightbulb" },
  { kind: "expense", name: "Internet", emoji: "📶", icon: "wifi" },
  { kind: "expense", name: "Groceries", emoji: "🛒", icon: "shopping-cart" },
  { kind: "expense", name: "Transportation", emoji: "🚌", icon: "bus" },
  { kind: "expense", name: "Car insurance", emoji: "🚗", icon: "car" },
  { kind: "expense", name: "Healthcare", emoji: "🩺", icon: "stethoscope" },
  { kind: "expense", name: "Debt payments", emoji: "💳", icon: "credit-card" },
  { kind: "expense", name: "Dining out", emoji: "🍽️", icon: "utensils" },
  { kind: "expense", name: "Shopping", emoji: "🛍️", icon: "shopping-bag" },
  { kind: "expense", name: "Subscriptions", emoji: "🔁", icon: "repeat" },
  { kind: "expense", name: "Personal care", emoji: "🧴", icon: "sparkles" },
  { kind: "expense", name: "Gifts and donations", emoji: "💝", icon: "heart" },
  { kind: "expense", name: "Travel", emoji: "✈️", icon: "plane" },
  { kind: "expense", name: "Miscellaneous", emoji: "📦", icon: "package" },
];

/**
 * Makes the starter categories, numbered within each kind. The caller runs it once: when the budget is first turned
 * on, the moment its currency is fixed.
 *
 * @param tx - The household update's transaction.
 * Side effects: writes `budget_category` rows; the household update's notice covers them.
 */
export async function addStarterCategories(tx: Tx): Promise<void> {
  const positions = { income: 0, expense: 0 };
  await tx.budgetCategory.createMany({
    data: STARTER_CATEGORIES.map((category) => {
      const sortOrder = positions[category.kind];
      positions[category.kind] += 1;
      return { ...category, sortOrder };
    }),
  });
}
