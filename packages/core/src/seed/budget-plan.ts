// budget-plan.ts: the demo household's budget: Alex's and Sam's, planned with the starter categories, last month's and
// this month's transactions up to today, splits between them, a repayment, and Alex's internet bill as a repeat.

// Amounts are invented, in the household's currency's minor units; nothing comes from anyone's real figures. Every
// row has a fixed id, so the seed stays idempotent per id (see demoId).

import { Temporal } from "@app/shared";
import { repeatCopyId } from "../budget/repeats";
import { STARTER_CATEGORIES } from "../budget/starters";
import type { BudgetCategoryKind } from "../generated/prisma/client";
import { demoId } from "./plan";

/** One part of a demo transaction: whose, the category in their budget, and how much. */
export interface DemoShare {
  readonly id: string;
  /** The part it's a share of (BUD-9). */
  readonly partId: string;
  readonly memberId: string;
  readonly categoryId: string;
  readonly amount: bigint;
}

/** A demo bill's total in one category (BUD-9): one for most, two for Costco's. */
export interface DemoPart {
  readonly id: string;
  readonly categoryId: string;
  readonly amount: bigint;
}

/** A demo transaction with its shares, the payer's first. */
export interface DemoEntry {
  readonly id: string;
  readonly date: Temporal.PlainDate;
  readonly amount: bigint;
  readonly payee: string;
  /** The demo merchant whose name the payee is (BUD-9), or null. */
  readonly merchantId: string | null;
  readonly paidByMemberId: string;
  readonly repeatId: string | null;
  readonly parts: readonly DemoPart[];
  readonly shares: readonly DemoShare[];
}

/** A demo merchant (BUD-9): its typed aliases, its proportions, and Alex's split where he has one. */
export interface DemoMerchant {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly {
    readonly id: string;
    readonly kind: "exact" | "contains";
    readonly pattern: string;
    readonly addedByMemberId: string;
  }[];
  readonly parts: readonly { readonly categoryId: string; readonly share: number }[];
  readonly preferences: readonly {
    readonly memberId: string;
    readonly split: {
      readonly mode: "equal";
      readonly others: readonly { readonly memberId: string }[];
    };
  }[];
}

/** The demo's budget rows. */
export interface DemoBudget {
  readonly categories: readonly {
    readonly id: string;
    readonly kind: BudgetCategoryKind;
    readonly name: string;
    readonly emoji: string;
    readonly icon: string;
    readonly sortOrder: number;
    /** Left out of the charts that compare categories, as the starter's rent or mortgage is (#1820). */
    readonly inCharts?: false;
  }[];
  readonly budgets: readonly { readonly id: string; readonly memberId: string }[];
  /** Sam shares his budget with Alex, so the demo's admin sees a shared one and the Household view. */
  readonly viewers: readonly { readonly budgetId: string; readonly memberId: string }[];
  readonly plans: readonly {
    readonly id: string;
    readonly budgetId: string;
    readonly categoryId: string;
    readonly amount: bigint;
  }[];
  readonly merchants: readonly DemoMerchant[];
  readonly entries: readonly DemoEntry[];
  readonly settlements: readonly {
    readonly id: string;
    readonly fromMemberId: string;
    readonly toMemberId: string;
    readonly amount: bigint;
    readonly date: Temporal.PlainDate;
    readonly month: Temporal.PlainYearMonth;
    readonly note: string;
  }[];
  readonly repeats: readonly {
    readonly id: string;
    readonly memberId: string;
    readonly dayOfMonth: number;
    readonly entry: {
      readonly amount: number;
      readonly payee: string;
      readonly categoryId: string;
    };
    readonly nextMonth: Temporal.PlainYearMonth;
  }[];
}

/** demoId's kinds for the budget's tables. */
const KIND = {
  budget: 27,
  category: 28,
  plan: 29,
  entry: 30,
  share: 31,
  settlement: 32,
  repeat: 33,
  merchant: 34,
  alias: 35,
  part: 36,
} as const;

/**
 * The demo's budget, dated from today: last month whole, and this month up to today, so nothing is in the future.
 *
 * @param today - The household's today.
 * @param alexId - The demo's admin.
 * @param samId - The demo's other adult.
 * @returns The rows.
 * @throws Error when a starter category the demo plans with has been renamed, which the unit test would catch.
 */
export function demoBudget(today: Temporal.PlainDate, alexId: string, samId: string): DemoBudget {
  const categories = STARTER_CATEGORIES.map((category, index) => ({
    id: demoId(KIND.category, index + 1),
    ...category,
    sortOrder: STARTER_CATEGORIES.slice(0, index).filter((other) => other.kind === category.kind)
      .length,
  }));
  /**
   * A starter category's id by name.
   *
   * @param name - Its name.
   * @returns The id.
   * @throws Error for a name the starter set doesn't have.
   */
  const category = (name: string) => {
    const found = categories.find((candidate) => candidate.name === name);
    if (found === undefined) throw new Error(`No starter category named ${name}.`);
    return found.id;
  };
  const alexBudget = demoId(KIND.budget, 1);
  const samBudget = demoId(KIND.budget, 2);
  const planned: readonly [string, string, number][] = [
    [alexBudget, "Salary or wages", 520_000],
    [alexBudget, "Rent or mortgage", 105_000],
    [alexBudget, "Utilities", 9_000],
    [alexBudget, "Internet", 6_500],
    [alexBudget, "Groceries", 45_000],
    [alexBudget, "Transportation", 18_000],
    [alexBudget, "Dining out", 20_000],
    [alexBudget, "Subscriptions", 4_500],
    [alexBudget, "Shopping", 15_000],
    [samBudget, "Salary or wages", 410_000],
    [samBudget, "Rent or mortgage", 105_000],
    [samBudget, "Utilities", 9_000],
    [samBudget, "Groceries", 45_000],
    [samBudget, "Car insurance", 14_000],
    [samBudget, "Dining out", 15_000],
    [samBudget, "Personal care", 8_000],
  ];

  const thisMonth = today.toPlainYearMonth();
  const lastMonth = thisMonth.subtract({ months: 1 });
  const entries: DemoEntry[] = [];
  /**
   * Adds a transaction on a day of a month, if that day has come; split equally with the other adult when asked, the
   * payer taking the odd cent.
   *
   * @param month - Its month.
   * @param day - Its day, a shorter month's last day past its end.
   * @param amount - Its total, in minor units.
   * @param payee - Who it was paid to or received from.
   * @param payer - Who paid.
   * @param name - The starter category's name, in each budget.
   * @param split - Whether it's split with the other adult.
   * @param repeatId - The repeat it's a copy of, with the copy's derived id.
   */
  const add = (
    month: Temporal.PlainYearMonth,
    day: number,
    amount: number,
    payee: string,
    payer: string,
    name: string,
    split = false,
    repeatId: string | null = null,
  ) => {
    const date = month.toPlainDate({ day: Math.min(day, month.daysInMonth) });
    if (Temporal.PlainDate.compare(date, today) > 0) return;
    const n = entries.length + 1;
    const other = payer === alexId ? samId : alexId;
    const theirs = split ? Math.floor(amount / 2) : 0;
    const partId = demoId(KIND.part, n);
    const shares: DemoShare[] = [
      {
        id: demoId(KIND.share, n * 2 - 1),
        partId,
        memberId: payer,
        categoryId: category(name),
        amount: BigInt(amount - theirs),
      },
      ...(split
        ? [
            {
              id: demoId(KIND.share, n * 2),
              partId,
              memberId: other,
              categoryId: category(name),
              amount: BigInt(theirs),
            },
          ]
        : []),
    ];
    entries.push({
      id: repeatId === null ? demoId(KIND.entry, n) : repeatCopyId(repeatId, month),
      date,
      amount: BigInt(amount),
      payee,
      merchantId: merchants.find((merchant) => merchant.name === payee)?.id ?? null,
      paidByMemberId: payer,
      repeatId,
      parts: [{ id: partId, categoryId: category(name), amount: BigInt(amount) }],
      shares,
    });
  };

  const internet = demoId(KIND.repeat, 1);
  // The household's merchants (BUD-9): Costco across two categories, with an exact alias as a bank writes it and Alex
  // splitting it with Sam, and the shops the demo's transactions are with, each by its words.
  const shops: readonly (readonly [string, readonly (readonly [string, number])[]])[] = [
    [
      "Costco",
      [
        ["Groceries", 8000],
        ["Shopping", 2000],
      ],
    ],
    ["Corner Market", [["Groceries", 10_000]]],
    ["Fresh Fields", [["Groceries", 10_000]]],
    ["Metro Card", [["Transportation", 10_000]]],
    ["Fiberlink", [["Internet", 10_000]]],
  ];
  const merchants: DemoMerchant[] = shops.map(([name, parts], index) => ({
    id: demoId(KIND.merchant, index + 1),
    name,
    aliases: [
      {
        id: demoId(KIND.alias, index + 1),
        kind: name === "Costco" ? "exact" : "contains",
        pattern: name === "Costco" ? "costco whse" : name.toLowerCase(),
        addedByMemberId: alexId,
      },
    ],
    parts: parts.map(([category_, share]) => ({ categoryId: category(category_), share })),
    preferences:
      name === "Costco"
        ? [{ memberId: alexId, split: { mode: "equal", others: [{ memberId: samId }] } }]
        : [],
  }));
  for (const month of [lastMonth, thisMonth]) {
    add(month, 1, 520_000, "Acme Design Co.", alexId, "Salary or wages");
    add(month, 1, 410_000, "Brooklyn Public Library", samId, "Salary or wages");
    add(month, 1, 210_000, "Parkside Properties", alexId, "Rent or mortgage", true);
    add(month, 3, 6_500, "Fiberlink", alexId, "Internet", false, internet);
    add(month, 5, 12_480, "Corner Market", samId, "Groceries", true);
    add(month, 9, 3_850, "Luigi's Pizzeria", alexId, "Dining out");
    add(month, 12, 17_640, "Fresh Fields", alexId, "Groceries", true);
    add(month, 14, 17_400, "City Power & Gas", samId, "Utilities", true);
    add(month, 15, 14_000, "SafeDrive Insurance", samId, "Car insurance");
    add(month, 18, 4_500, "Streamly", alexId, "Subscriptions");
    add(month, 20, 9_260, "Corner Market", alexId, "Groceries", true);
    add(month, 23, 6_200, "Noodle House", samId, "Dining out");
    add(month, 26, 2_750, "Metro Card", alexId, "Transportation");
  }
  // A Costco bill across two categories (BUD-9), as its proportions start it: groceries Alex splits with Sam, and
  // household things he keeps. Its parts and shares are numbered apart from the one-part transactions'.
  const costcoDay = thisMonth.toPlainDate({ day: 7 });
  const costco = merchants.find((merchant) => merchant.name === "Costco");
  if (costco !== undefined && Temporal.PlainDate.compare(costcoDay, today) <= 0) {
    const groceries = {
      id: demoId(KIND.part, 1001),
      categoryId: category("Groceries"),
      amount: 16_000n,
    };
    const shopping = {
      id: demoId(KIND.part, 1002),
      categoryId: category("Shopping"),
      amount: 4_000n,
    };
    entries.push({
      id: demoId(KIND.entry, 1001),
      date: costcoDay,
      amount: 20_000n,
      payee: "COSTCO WHSE #0456",
      merchantId: costco.id,
      paidByMemberId: alexId,
      repeatId: null,
      parts: [groceries, shopping],
      shares: [
        {
          id: demoId(KIND.share, 2001),
          partId: groceries.id,
          memberId: alexId,
          categoryId: groceries.categoryId,
          amount: 8_000n,
        },
        {
          id: demoId(KIND.share, 2002),
          partId: groceries.id,
          memberId: samId,
          categoryId: groceries.categoryId,
          amount: 8_000n,
        },
        {
          id: demoId(KIND.share, 2003),
          partId: shopping.id,
          memberId: alexId,
          categoryId: shopping.categoryId,
          amount: 4_000n,
        },
      ],
    });
  }
  // The internet bill's next copy: this month's once its day has come, which the worker then adds as any repeat's.
  const internetDue = thisMonth.toPlainDate({ day: 3 });

  return {
    categories,
    budgets: [
      { id: alexBudget, memberId: alexId },
      { id: samBudget, memberId: samId },
    ],
    viewers: [{ budgetId: samBudget, memberId: alexId }],
    plans: planned.map(([budgetId, name, amount], index) => ({
      id: demoId(KIND.plan, index + 1),
      budgetId,
      categoryId: category(name),
      amount: BigInt(amount),
    })),
    merchants,
    entries,
    settlements: [
      {
        id: demoId(KIND.settlement, 1),
        fromMemberId: samId,
        toMemberId: alexId,
        amount: 100_000n,
        date: lastMonth.toPlainDate({ day: 28 }),
        month: lastMonth,
        note: "Last month's share of the rent",
      },
    ],
    repeats: [
      {
        id: internet,
        memberId: alexId,
        dayOfMonth: 3,
        entry: { amount: 6_500, payee: "Fiberlink", categoryId: category("Internet") },
        nextMonth:
          Temporal.PlainDate.compare(internetDue, today) <= 0
            ? thisMonth.add({ months: 1 })
            : thisMonth,
      },
    ],
  };
}
