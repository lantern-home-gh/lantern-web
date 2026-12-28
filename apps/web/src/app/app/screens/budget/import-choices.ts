// import-choices.ts: the import preview's rules: which lines start ticked, what each is filed under (the person's
// choice, else its merchant's, its proportions too), what Import sends, and whether it can be sent yet.

import {
  proportionAmounts,
  workOutSplit,
  type BudgetCategoryKind,
  type BudgetMerchant,
  type BudgetMerchantSplit,
  type BudgetImportCheckResponse,
  type BudgetImportLine,
  type NewBudgetImportBody,
  type StatementLine,
  type StatementMapping,
} from "@app/shared";

/** One line's check: imported before, or a transaction it may be. */
export type LineCheck = BudgetImportCheckResponse["lines"][number];

/** What the person chose for the lines: which are ticked and each one's category, by the line's row in the file. */
export interface PreviewChoices {
  readonly ticked: ReadonlyMap<number, boolean>;
  readonly categories: ReadonlyMap<number, string>;
  /** The lines whose suggested merchant the person confirmed (#1829); none when left out. */
  readonly confirmed?: ReadonlySet<number>;
  /** A merchant the person picked for a line in its combobox (#1831), in place of the check's; none when left out. */
  readonly picked?: ReadonlyMap<number, Filing>;
}

/** A merchant as a line is filed with it: the check's answer, or one the person picked. */
export type Filing = NonNullable<LineCheck["merchant"]>;

/**
 * A merchant the person picked, as a line's filing: its largest proportion's category, its proportions, and the
 * reader's own split for it.
 *
 * @param merchant - The merchant.
 * @returns The filing, which counts as chosen.
 */
export function filingOf(merchant: BudgetMerchant): Filing {
  return {
    id: merchant.id,
    name: merchant.name,
    how: "alias",
    categoryId: merchant.parts[0]?.categoryId ?? null,
    parts: merchant.parts,
    split: merchant.split,
  };
}

/**
 * The merchant a line is filed with: one the person picked; else one an alias matched, which files without asking, or a
 * suggested one the person confirmed (BUD-9, #1829).
 *
 * @param line - The line.
 * @param check - Its check.
 * @param choices - The person's choices.
 * @returns The merchant, or null for none yet.
 */
export function merchantOf(
  line: StatementLine,
  check: LineCheck | undefined,
  choices: PreviewChoices,
): Filing | null {
  const picked = choices.picked?.get(line.row);
  if (picked !== undefined) return picked;
  const merchant = check?.merchant ?? null;
  if (merchant === null) return null;
  return merchant.how !== "suggested" || choices.confirmed?.has(line.row) === true
    ? merchant
    : null;
}

/**
 * Whether a line starts ticked: money out, not imported before, and not looking like a transaction already in the
 * budget. Money in starts unticked (BUD-7): a salary or a transfer from savings is often already planned or typed.
 *
 * @param line - The line.
 * @param check - Its check, once the server has answered.
 * @returns True to tick it.
 */
export function startsTicked(line: StatementLine, check: LineCheck | undefined): boolean {
  return line.amount < 0n && check?.imported !== true && (check?.similar ?? null) === null;
}

/**
 * Whether a line is ticked: as the person set it, or as it starts. A line imported before never is.
 *
 * @param line - The line.
 * @param check - Its check.
 * @param choices - The person's choices.
 * @returns True when it's ticked.
 */
export function isTicked(
  line: StatementLine,
  check: LineCheck | undefined,
  choices: PreviewChoices,
): boolean {
  if (check?.imported === true) return false;
  return choices.ticked.get(line.row) ?? startsTicked(line, check);
}

/**
 * What a line is filed under: the category the person chose, else the one its merchant gives (#1606, BUD-9).
 *
 * @param line - The line.
 * @param check - Its check, with the merchant it names.
 * @param choices - The person's choices.
 * @returns The category's id, or undefined for none yet.
 */
export function categoryOf(
  line: StatementLine,
  check: LineCheck | undefined,
  choices: PreviewChoices,
): string | undefined {
  return (
    choices.categories.get(line.row) ?? merchantOf(line, check, choices)?.categoryId ?? undefined
  );
}

/**
 * Whether a line is filed by its merchant rather than by the person, so the importer's split for it goes with it.
 *
 * @param line - The line.
 * @param check - Its check.
 * @param choices - The person's choices.
 * @returns True when the merchant's category stands.
 */
export function filedByMerchant(
  line: StatementLine,
  check: LineCheck | undefined,
  choices: PreviewChoices,
): boolean {
  const categoryId = merchantOf(line, check, choices)?.categoryId;
  if (categoryId == null) return false;
  const chosen = choices.categories.get(line.row);
  return chosen === undefined || chosen === categoryId;
}

/**
 * The importer's split for a line's merchant worked out for the line: the transaction's total in its category's
 * direction (spending positive, as the server turns it, #1601), divided as the split says, the importer taking the rest. Income is never split, and a
 * split that doesn't hold is left off, the whole then the importer's.
 *
 * @param line - The line.
 * @param check - Its check, with the merchant.
 * @param kind - The merchant's category's kind.
 * @param payerId - The importer.
 * @returns Each adult's part, or undefined for none.
 */
export function merchantSplit(
  line: StatementLine,
  check: LineCheck | undefined,
  kind: BudgetCategoryKind | undefined,
  payerId: string,
): BudgetImportLine["split"] {
  return splitFor(line.amount, check?.merchant?.split ?? null, kind, payerId);
}

/**
 * An adult's split for a merchant worked out for an amount as a statement signs it (a line's, or one part's), in the
 * transaction's direction; none for income or a split that doesn't hold.
 *
 * @param amount - Minor units, money out negative.
 * @param split - The adult's split for the merchant, or null.
 * @param kind - The category's kind.
 * @param payerId - The importer.
 * @returns Each adult's part, or undefined for none.
 */
export function splitFor(
  amount: bigint,
  split: BudgetMerchantSplit | null,
  kind: BudgetCategoryKind | undefined,
  payerId: string,
): BudgetImportLine["split"] {
  if (split === null || kind !== "expense") return undefined;
  const total = -amount;
  const percents = Object.fromEntries(
    split.others.map((other) => [other.memberId, other.percent ?? 0]),
  );
  const worked = workOutSplit(
    total,
    payerId,
    split.others.map((other) => other.memberId),
    split.mode,
    percents,
  );
  return worked.valid
    ? worked.parts.map((part) => ({ memberId: part.memberId, amount: Number(part.amount) }))
    : undefined;
}

/**
 * A line filed by a merchant across several categories (BUD-9): each part its proportion of the line's amount as the
 * statement signs it, the odd cents in the largest; none while the person chose a category or the merchant has one.
 *
 * @param line - The line.
 * @param check - Its check.
 * @param choices - The person's choices.
 * @returns The categories and amounts, or null for one category.
 */
export function linePartsOf(
  line: StatementLine,
  check: LineCheck | undefined,
  choices: PreviewChoices,
): { categoryId: string; amount: number }[] | null {
  const parts = merchantOf(line, check, choices)?.parts ?? [];
  if (parts.length < 2 || !filedByMerchant(line, check, choices)) return null;
  return proportionAmounts(Number(line.amount), parts);
}

/**
 * The ticked lines still without a category, which Import waits for.
 *
 * @param lines - The lines.
 * @param checks - Their checks, in the same order.
 * @param choices - The person's choices.
 * @returns Their rows.
 */
export function unfiled(
  lines: readonly StatementLine[],
  checks: readonly (LineCheck | undefined)[],
  choices: PreviewChoices,
): number[] {
  return lines
    .filter(
      (line, index) =>
        isTicked(line, checks[index], choices) &&
        categoryOf(line, checks[index], choices) === undefined,
    )
    .map((line) => line.row);
}

/**
 * What Import sends: the ticked lines with their categories and their places among identical lines in the whole file.
 *
 * @param input - The import.
 * @param input.account - The account: one of the person's, or a new one by name.
 * @param input.mapping - The mapping the file was read by, which the account keeps.
 * @param input.fileName - The file's name.
 * @param input.lines - Every line read from the file, in its order.
 * @param input.occurrences - Each line's place among identical lines (`lineOccurrences`), in the same order.
 * @param input.checks - Their checks, in the same order.
 * @param input.choices - The person's choices.
 * @param input.kinds - Each category's kind, for a merchant's split.
 * @param input.payerId - The importer, who takes the rest of a split.
 * @returns The body, its lines the ticked ones with a category and the merchant the check found, each filed by its
 *   merchant with the importer's split for it.
 */
export function importBody(input: {
  readonly account: NewBudgetImportBody["account"];
  readonly mapping: StatementMapping;
  readonly fileName: string;
  readonly lines: readonly StatementLine[];
  readonly occurrences: readonly number[];
  readonly checks: readonly (LineCheck | undefined)[];
  readonly choices: PreviewChoices;
  readonly kinds: ReadonlyMap<string, BudgetCategoryKind>;
  readonly payerId: string;
}): NewBudgetImportBody {
  const { lines, occurrences, checks, choices } = input;
  return {
    account: input.account,
    mapping: input.mapping,
    fileName: input.fileName,
    lines: lines.flatMap((line, index) => {
      const check = checks[index];
      const categoryId = categoryOf(line, check, choices);
      if (!isTicked(line, check, choices) || categoryId === undefined) return [];
      const merchant = merchantOf(line, check, choices);
      const byMerchant = filedByMerchant(line, check, choices);
      const parts = linePartsOf(line, check, choices);
      const split =
        byMerchant && parts === null
          ? splitFor(
              line.amount,
              merchant?.split ?? null,
              input.kinds.get(categoryId),
              input.payerId,
            )
          : undefined;
      return [
        {
          ...(split === undefined ? {} : { split }),
          // A merchant across several categories files the line as its proportions, each part split by the importer's
          // own split for it (BUD-9).
          ...(parts === null
            ? {}
            : {
                parts: parts.map((part) => {
                  const partSplit = splitFor(
                    BigInt(part.amount),
                    merchant?.split ?? null,
                    input.kinds.get(part.categoryId),
                    input.payerId,
                  );
                  return { ...part, ...(partSplit === undefined ? {} : { split: partSplit }) };
                }),
              }),
          date: line.date.toString(),
          amount: Number(line.amount),
          payee: line.payee === "" ? null : line.payee,
          note: line.note,
          occurrence: occurrences[index] ?? 0,
          categoryId,
          merchantId: merchant?.id ?? null,
          // A suggestion the person confirmed, or a merchant they picked, keeps the payee's text as an alias as the
          // import runs (#1829).
          ...((check?.merchant?.how === "suggested" && choices.confirmed?.has(line.row) === true) ||
          choices.picked?.has(line.row) === true
            ? { learnAlias: true }
            : {}),
        },
      ];
    }),
  };
}
