// offline-budget.ts: the budget as the screens show it: the cached transactions and month, with the writes still
// waiting folded in, so a transaction made or changed offline shows at once and a refetch never flips it back.

// The month's figures are worked out again with the shared monthFigures (BUD-6): each category's actual moves by what
// the waiting writes change in the month's transactions, compared with the cached ones. A change to a transaction the
// cache doesn't hold waits for the server's answer instead. A bill across categories (BUD-9) moves each part's share
// in its own category, and a share is refiled or sent back a part at a time, as the server does.

import {
  Temporal,
  budgetShares,
  entryParts,
  entryTies,
  monthFigures,
  nettedShares,
  paidBackByTies,
  paysBackTies,
  tiedAmount,
  wholeShare,
  type BudgetEntry,
  type BudgetEntryPart,
  type BudgetMonth,
  type BudgetSplitPart,
  type BudgetTie,
} from "@app/shared";
import type {
  EntryCreateVariables,
  EntryUpdateVariables,
  ShareRefileVariables,
  TieSide,
  TieVariables,
  UntieVariables,
} from "./offline-writes-budget";
import { usePendingWrites, type PendingWrite } from "./offline-writes";
import { useBudgetEntries, useBudgetMonth } from "./queries";

/** A transaction as a screen shows it, marked while a write to it waits (DSP-8). */
export type EntryShown = BudgetEntry & { readonly pending?: true };

/**
 * A month's transactions in one budget with the waiting writes folded in, in queue order: adds that count in it, changes,
 * refiles, deletes, and sends back.
 *
 * @param entries - The transactions as the server last read them.
 * @param pending - The budget's writes still waiting.
 * @param ownerId - Whose budget it is.
 * @param month - The month shown.
 * @returns The transactions to show, newest day first.
 */
export function applyPendingEntryWrites(
  entries: readonly BudgetEntry[],
  pending: readonly PendingWrite<unknown>[],
  ownerId: string,
  month: Temporal.PlainYearMonth,
): EntryShown[] {
  let shown: EntryShown[] = [...entries];
  const inMonth = (date: Temporal.PlainDate) => date.toPlainYearMonth().equals(month);
  for (const { key, variables } of pending) {
    switch (key[2]) {
      case "create": {
        const added = createdEntry(variables as EntryCreateVariables, ownerId);
        if (
          added !== null &&
          inMonth(added.date) &&
          !shown.some((entry) => entry.id === added.id)
        ) {
          shown.push(added);
        }
        break;
      }
      case "update": {
        const { id, body } = variables as EntryUpdateVariables;
        shown = shown.flatMap((entry) => {
          if (entry.id !== id) return [entry];
          const changed = updatedEntry(entry, body, ownerId);
          return inMonth(changed.date) ? [changed] : [];
        });
        break;
      }
      case "refile": {
        const { shareId, categoryId } = variables as ShareRefileVariables;
        shown = shown.map((entry) =>
          budgetShares(entry).some((share) => share.id === shareId)
            ? withParts(
                entry,
                entryParts(entry).map((part) =>
                  part.share?.id === shareId
                    ? { ...part, share: { ...part.share, categoryId } }
                    : part,
                ),
              )
            : entry,
        );
        break;
      }
      case "remove": {
        const { id } = variables as { id: string };
        // A deleted side unties the others, which count in full again (BUD-10).
        const partners = partnersOf(shown, id);
        shown = shown
          .filter((entry) => entry.id !== id)
          .map((entry) => untiedEntry(entry, { id }, partners));
        break;
      }
      case "tie":
        shown = shown.map((entry) => tiedEntry(entry, variables as TieVariables));
        break;
      case "untie": {
        const untie = variables as UntieVariables;
        const partners = partnersOf(shown, untie.id);
        shown = shown.map((entry) => untiedEntry(entry, untie, partners));
        break;
      }
      case "send-back": {
        const { shareId } = variables as { shareId: string };
        // The share leaves this budget; a transaction with no share left in it leaves the list.
        shown = shown.flatMap((entry) => {
          if (!budgetShares(entry).some((share) => share.id === shareId)) return [entry];
          const parts = entryParts(entry).map((part) =>
            part.share?.id === shareId ? { ...part, share: null } : part,
          );
          return parts.some((part) => part.share !== null) ? [withParts(entry, parts)] : [];
        });
        break;
      }
      default:
        break;
    }
  }
  return shown.sort((a, b) => Temporal.PlainDate.compare(b.date, a.date));
}

/**
 * A month's figures with the waiting writes folded in: each category's actual moved by what they change in its
 * transactions, then everything worked out again with the shared figures.
 *
 * @param figures - The month as the server last read it.
 * @param before - The month's transactions as cached.
 * @param after - The same with the waiting writes folded in.
 * @returns The figures to show.
 */
export function applyPendingMonthWrites(
  figures: BudgetMonth,
  before: readonly BudgetEntry[],
  after: readonly BudgetEntry[],
): BudgetMonth {
  const moved = new Map<string, number>();
  const add = (entries: readonly BudgetEntry[], sign: 1 | -1) => {
    for (const entry of entries) {
      // Netted by its tie (BUD-10), as the server's figures are.
      for (const share of nettedShares(entry)) {
        moved.set(share.categoryId, (moved.get(share.categoryId) ?? 0) + sign * share.amount);
      }
    }
  };
  add(after, 1);
  add(before, -1);
  if ([...moved.values()].every((amount) => amount === 0)) return figures;
  return {
    month: figures.month,
    // The server's largest transactions stand until it reads again; only the figures move with waiting writes.
    top: figures.top,
    ...monthFigures(
      figures.categories.map((line) => ({
        categoryId: line.categoryId,
        kind: line.kind,
        planned: line.planned,
        actual: line.actual + (moved.get(line.categoryId) ?? 0),
      })),
    ),
  };
}

/**
 * A month's transactions as a screen shows them: one budget's with the waiting writes folded in, or the Household
 * view's several as the server last read them.
 *
 * @param ids - The budget shown, or the Household view's budgets.
 * @param ownerId - Whose budget it is, for one budget; null for the Household view, which has no overlay.
 * @param month - The month.
 * @param filter - Words and a category, as the server's read takes them; the waiting adds are matched the same way.
 * @param filter.q - Words to find in the payee or note.
 * @param filter.category - A category's id.
 * @returns The transactions, and whether any read is loading or failed.
 */
export function useBudgetEntriesView(
  ids: readonly string[],
  ownerId: string | null,
  month: Temporal.PlainYearMonth,
  filter: { readonly q: string; readonly category: string },
) {
  const read = useBudgetEntries(ids, month, filter);
  const pending = usePendingWrites<unknown>("budget_entry");
  if (ownerId === null || pending.length === 0) return read;
  const words = filter.q.toLocaleLowerCase();
  const entries = applyPendingEntryWrites(read.entries, pending, ownerId, month).filter(
    (entry) =>
      (filter.category === "" || entry.share.categoryId === filter.category) &&
      (words === "" ||
        `${entry.payee ?? ""} ${entry.note ?? ""}`.toLocaleLowerCase().includes(words)),
  );
  return { ...read, entries };
}

/**
 * A month's figures as a screen shows them: one budget's with the waiting writes folded in, or the Household view's as
 * the server last read them.
 *
 * @param id - A budget's id, or `household`.
 * @param ownerId - Whose budget it is; null for the Household view.
 * @param month - The month.
 * @returns The month's query, its data overlaid.
 */
export function useBudgetMonthView(
  id: string,
  ownerId: string | null,
  month: Temporal.PlainYearMonth,
) {
  const figures = useBudgetMonth(id, month, true);
  // The month's transactions, unfiltered, are what the waiting writes are compared with.
  const base = useBudgetEntries(ownerId === null ? [] : [id], month, { q: "", category: "" });
  const pending = usePendingWrites<unknown>("budget_entry");
  if (figures.data === undefined || ownerId === null || pending.length === 0) return figures;
  const after = applyPendingEntryWrites(base.entries, pending, ownerId, month);
  return { ...figures, data: applyPendingMonthWrites(figures.data, base.entries, after) };
}

/** A part as a write's body gives it, with every adult's share of it. */
interface GivenPart {
  readonly categoryId: string;
  readonly amount: number;
  readonly split: readonly BudgetSplitPart[];
}

/**
 * The parts a write's body gives: its parts, or the one its category and split make; a part without a split is the
 * payer's alone.
 *
 * @param body - The write's body.
 * @param body.amount - Its total.
 * @param body.categoryId - The one-part shorthand's category.
 * @param body.split - The one-part shorthand's split.
 * @param body.parts - Its parts.
 * @param payerId - Who paid.
 * @returns The parts.
 */
function givenParts(
  body: {
    readonly amount: number;
    readonly categoryId?: string;
    readonly split?: readonly BudgetSplitPart[];
    readonly parts?: readonly {
      readonly categoryId: string;
      readonly amount: number;
      readonly split?: readonly BudgetSplitPart[];
    }[];
  },
  payerId: string,
): GivenPart[] {
  const given = body.parts ?? [
    { categoryId: body.categoryId ?? "", amount: body.amount, split: body.split },
  ];
  return given.map((part) => ({
    categoryId: part.categoryId,
    amount: part.amount,
    split: part.split ?? [{ memberId: payerId, amount: part.amount }],
  }));
}

/**
 * The parts as one budget shows them: each one's share there, keeping a part's ids and another adult's category from
 * the part at the same place before, as the server keeps a part's row.
 *
 * @param id - The transaction.
 * @param given - The parts given.
 * @param payerId - Who paid.
 * @param ownerId - Whose budget it is.
 * @param before - The parts as they were, for a change.
 * @returns The parts.
 */
function shownParts(
  id: string,
  given: readonly GivenPart[],
  payerId: string,
  ownerId: string,
  before: readonly BudgetEntryPart[] = [],
): BudgetEntryPart[] {
  return given.map((part, index) => {
    const mine = part.split.find((each) => each.memberId === ownerId);
    const was = before[index];
    return {
      id: was?.id ?? `pending:${id}:${String(index)}`,
      categoryId: part.categoryId,
      amount: part.amount,
      share:
        mine === undefined
          ? null
          : {
              id: was?.share?.id ?? `pending:${id}:${String(index)}`,
              memberId: ownerId,
              // Another adult keeps the category they filed their share under; the payer's follows the part's.
              categoryId:
                ownerId === payerId ? part.categoryId : (was?.share?.categoryId ?? part.categoryId),
              amount: mine.amount,
              addedByMemberId: was?.share?.addedByMemberId ?? payerId,
            },
      split: ownerId === payerId ? [...part.split] : null,
    };
  });
}

/**
 * A transaction with new parts, its older whole `share` and `split` worked out from them, marked as waiting.
 *
 * @param entry - The transaction.
 * @param parts - Its parts now.
 * @returns It with them.
 */
function withParts<T extends BudgetEntry>(
  entry: T,
  parts: BudgetEntryPart[],
): T & { pending: true } {
  const share = wholeShare(parts.flatMap((part) => (part.share === null ? [] : [part.share])));
  const totals = new Map<string, number>();
  for (const part of parts) {
    for (const each of part.split ?? []) {
      totals.set(each.memberId, (totals.get(each.memberId) ?? 0) + each.amount);
    }
  }
  return {
    ...entry,
    parts,
    share: share ?? entry.share,
    split:
      entry.split === null && !parts.some((part) => part.split !== null)
        ? null
        : [...totals].map(([memberId, amount]) => ({ memberId, amount })),
    pending: true,
  };
}

/**
 * A waiting add as one budget shows it.
 *
 * @param variables - The add.
 * @param ownerId - Whose budget it is.
 * @returns The transaction with that budget's shares, or null when it has none there.
 */
function createdEntry(variables: EntryCreateVariables, ownerId: string): EntryShown | null {
  const { body, payerId } = variables;
  const parts = shownParts(body.id, givenParts(body, payerId), payerId, ownerId);
  const share = wholeShare(parts.flatMap((part) => (part.share === null ? [] : [part.share])));
  if (share === null) return null;
  return withParts(
    {
      id: body.id,
      date: Temporal.PlainDate.from(body.date),
      amount: body.amount,
      payee: body.payee ?? null,
      merchantId: body.merchantId ?? null,
      note: body.note ?? null,
      paidByMemberId: payerId,
      source: "typed",
      repeatId: null,
      share,
      split: payerId === ownerId ? [] : null,
    },
    parts,
  );
}

/**
 * A transaction with a waiting change applied, as one budget shows it, as the server applies it: new parts replace
 * the bill's; the one-part shorthand (a category, a split, or a new total) makes it one part, a new total without a
 * new split keeping the others' shares and giving the payer the rest; neither leaves the parts as they are.
 *
 * @param entry - The transaction as cached.
 * @param body - The fields the change sets.
 * @param ownerId - Whose budget it is.
 * @returns The changed transaction.
 */
function updatedEntry(
  entry: BudgetEntry,
  body: EntryUpdateVariables["body"],
  ownerId: string,
): EntryShown {
  const amount = body.amount ?? entry.amount;
  const fields = {
    ...entry,
    date: body.date === undefined ? entry.date : Temporal.PlainDate.from(body.date),
    amount,
    payee: body.payee === undefined ? entry.payee : body.payee,
    merchantId: body.merchantId === undefined ? entry.merchantId : body.merchantId,
    note: body.note === undefined ? entry.note : body.note,
    pending: true as const,
  };
  const before = entryParts(entry);
  const payerId = entry.paidByMemberId;
  if (body.parts !== undefined) {
    return withParts(
      fields,
      shownParts(entry.id, givenParts({ ...body, amount }, payerId), payerId, ownerId, before),
    );
  }
  const shorthand =
    body.amount !== undefined || body.categoryId !== undefined || body.split !== undefined;
  // Without a change to the parts, or where this budget can't see the split (someone else's payment), or a total
  // alone on a bill in several categories, which the server refuses, the parts stay.
  const alone = before.length > 1 && body.categoryId === undefined && body.split === undefined;
  if (!shorthand || entry.split === null || alone) return fields;
  const others = entry.split.filter((part) => part.memberId !== payerId);
  const split = body.split ?? [
    { memberId: payerId, amount: amount - others.reduce((sum, part) => sum + part.amount, 0) },
    ...others,
  ];
  const categoryId = body.categoryId ?? before[0]?.categoryId ?? entry.share.categoryId;
  return withParts(
    fields,
    shownParts(entry.id, [{ categoryId, amount, split }], payerId, ownerId, before.slice(0, 1)),
  );
}

/**
 * A transaction with its ties replaced, the older single fields following as the first of each, as the server sends
 * them.
 *
 * @param entry - The transaction.
 * @param paysBack - Its ties as an income.
 * @param paidBackBy - Its ties as an expense.
 * @returns It with those ties.
 */
function withTies<T extends BudgetEntry>(
  entry: T,
  paysBack: readonly BudgetTie[],
  paidBackBy: readonly BudgetTie[],
): T {
  return {
    ...entry,
    paysBackTies: [...paysBack],
    paidBackByTies: [...paidBackBy],
    paysBack: paysBack[0] ?? null,
    paidBackBy: paidBackBy[0] ?? null,
  };
}

/**
 * A transaction with a waiting tie folded in (BUD-10): the income shows one more expense it pays back and the expense
 * one more income paying it back, the tied amount worked out as the server will from what each had left
 * (`tiedAmount`), so the rows and the figures move at once. A third transaction tied to either side counts the side's
 * new tie.
 *
 * NOTE: the server takes ties in the order made, and a waiting tie is the newest, so what each side had left when it
 * was chosen is what the server gives it, unless another device ties the same side meanwhile.
 *
 * @param entry - The transaction as shown.
 * @param tie - The waiting tie.
 * @returns It, tied where it's either side.
 */
export function tiedEntry<T extends BudgetEntry>(entry: T, tie: TieVariables): T {
  const amount = Number(tiedAmount(BigInt(tie.income.amount), BigInt(tie.expense.amount)));
  const side = (other: TieSide): BudgetTie => ({
    entryId: other.id,
    payee: other.payee,
    date: Temporal.PlainDate.from(other.date),
    amount,
    otherTies: other.ties ?? 0,
  });
  const paysBack = paysBackTies(entry);
  const paidBackBy = paidBackByTies(entry);
  if (entry.id === tie.income.id) {
    // A replay shows it once.
    if (paysBack.some((each) => each.entryId === tie.expense.id)) return entry;
    return { ...withTies(entry, [...paysBack, side(tie.expense)], paidBackBy), pending: true };
  }
  if (entry.id === tie.expense.id) {
    if (paidBackBy.some((each) => each.entryId === tie.income.id)) return entry;
    return { ...withTies(entry, paysBack, [...paidBackBy, side(tie.income)]), pending: true };
  }
  const sides = new Set([tie.income.id, tie.expense.id]);
  if (!entryTies(entry).some((each) => sides.has(each.entryId))) return entry;
  const more = (ties: readonly BudgetTie[]) =>
    ties.map((each) =>
      sides.has(each.entryId) ? { ...each, otherTies: (each.otherTies ?? 0) + 1 } : each,
    );
  return withTies(entry, more(paysBack), more(paidBackBy));
}

/**
 * The transactions tied to one, as far as the shown list knows: its own ties' other sides, and those whose ties name
 * it.
 *
 * @param shown - The transactions shown.
 * @param id - The transaction.
 * @returns Their ids.
 */
function partnersOf(shown: readonly BudgetEntry[], id: string): Set<string> {
  const partners = new Set<string>();
  for (const entry of shown) {
    if (entry.id === id) for (const tie of entryTies(entry)) partners.add(tie.entryId);
    else if (entryTies(entry).some((tie) => tie.entryId === id)) partners.add(entry.id);
  }
  return partners;
}

/**
 * A transaction with a waiting untie folded in (BUD-10): the pair named goes, or every tie of the transaction without
 * a `with`, as a deleted side's do; a tie to a side that lost ties counts one fewer of them.
 *
 * @param entry - The transaction as shown.
 * @param untie - The transaction untied, and the other side of the one tie, if named.
 * @param partners - The transactions tied to the one untied, for a tie of all of them.
 * @returns It, with the ties that go gone.
 */
export function untiedEntry<T extends BudgetEntry>(
  entry: T,
  untie: UntieVariables,
  partners: ReadonlySet<string> = new Set(),
): T {
  const other = untie.with;
  const goes = (tie: BudgetTie) =>
    entry.id === untie.id
      ? other === undefined || tie.entryId === other
      : tie.entryId === untie.id && (other === undefined || entry.id === other);
  const fewer = other === undefined ? partners : new Set([untie.id, other]);
  const keep = (ties: readonly BudgetTie[]) =>
    ties
      .filter((tie) => !goes(tie))
      .map((tie) =>
        fewer.has(tie.entryId) ? { ...tie, otherTies: Math.max(0, (tie.otherTies ?? 0) - 1) } : tie,
      );
  if (!entryTies(entry).some((tie) => goes(tie) || fewer.has(tie.entryId))) return entry;
  return withTies(entry, keep(paysBackTies(entry)), keep(paidBackByTies(entry)));
}
