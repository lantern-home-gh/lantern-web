// test-support.ts: a transaction written straight to the database for a test, with its one part and its shares, as
// the writes leave one.

// Tests that need a transaction from a time or a source no route makes write it here. Since #1828 a share belongs to a
// part, so a fixture can't nest shares under the transaction alone.

import type { Db } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";

/** A share a fixture gives: whose, filed where, how much, and who added it. */
export interface TestShare {
  readonly memberId: string;
  readonly categoryId: string;
  readonly amount: bigint | number;
  readonly addedByMemberId: string;
}

/**
 * Writes a transaction with one part, its total under the payer's share's category (or the first share's), and its
 * shares in that part.
 *
 * @param db - The database.
 * @param data - The transaction's own fields, without shares or parts.
 * @param shares - Its shares, at least one.
 * @returns The transaction's row, and its part's id.
 * @throws Error without shares, which no write leaves.
 * Side effects: writes `budget_entry`, `budget_entry_part`, and `budget_share` rows.
 */
export async function addTestEntry(
  db: Db,
  data: Omit<Prisma.BudgetEntryUncheckedCreateInput, "shares" | "parts">,
  shares: readonly TestShare[],
): Promise<{ readonly id: string; readonly partId: string }> {
  const payer = shares.find((share) => share.memberId === data.paidByMemberId) ?? shares[0];
  if (payer === undefined) throw new Error("A transaction has shares.");
  const id = data.id ?? uuidv7();
  const partId = uuidv7();
  await db.budgetEntry.create({ data: { ...data, id } });
  await db.budgetEntryPart.create({
    data: {
      id: partId,
      entryId: id,
      position: 0,
      categoryId: payer.categoryId,
      amount: data.amount,
    },
  });
  await db.budgetShare.createMany({
    data: shares.map((share) => ({ ...share, amount: BigInt(share.amount), entryId: id, partId })),
  });
  return { id, partId };
}
