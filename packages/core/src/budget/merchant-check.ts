// merchant-check.ts: whether a transaction may name a merchant, held until the write is done, and a payee's text
// learned as one of its aliases in the same write.

// Apart from merchants.ts, which reads categories through entries.ts, so the transaction writes can check a merchant
// without an import cycle.

import { learnable, normalizePayee } from "@app/shared";
import type { Tx } from "../db";
import { ValidationFailedError } from "../errors";

/**
 * Checks a transaction may name a merchant, holding its row FOR SHARE so a merge or an archive waits until the write is
 * done, and then finds the one kept or a merchant it may no longer name.
 *
 * @param tx - The transaction.
 * @param merchantId - The merchant.
 * @throws ValidationFailedError `unknown_merchant` for one that doesn't exist or is archived.
 */
export async function checkMerchant(tx: Tx, merchantId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ archived_at: Date | null }[]>`
    SELECT "archived_at" FROM "budget_merchant" WHERE "id" = ${merchantId}::uuid FOR SHARE`;
  const row = rows[0];
  if (row?.archived_at !== null) {
    throw new ValidationFailedError("There is no such merchant to file under.", "unknown_merchant");
  }
}

/**
 * Keeps a payee's normalized text as a learned exact alias of a merchant (decision 1826, "Learning"), in the write that
 * confirmed or picked the merchant for it: a transaction or an import. A text under three letters is never kept; one
 * the merchant has already is left as it is; one another merchant holds moves to this one, the latest confirmation
 * winning.
 *
 * NOTE: under the household-wide merchant lock, as every merchant write is, so two confirmations of one text land one
 * after the other and the alias is never made twice.
 *
 * @param tx - The transaction.
 * @param merchantId - The merchant, checked already.
 * @param memberId - Who confirmed it, who sees the alias listed.
 * @param payee - The payee as written.
 * Side effects: writes or moves a `budget_merchant_alias`.
 */
export async function learnAlias(
  tx: Tx,
  merchantId: string,
  memberId: string,
  payee: string | null,
): Promise<void> {
  const pattern = normalizePayee(payee ?? "");
  if (!learnable(pattern)) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${MERCHANT_LOCK}::bigint)`;
  const held = await tx.budgetMerchantAlias.findUnique({
    where: { kind_pattern: { kind: "exact", pattern } },
  });
  if (held?.merchantId === merchantId) return;
  if (held !== null) {
    await tx.budgetMerchantAlias.update({ where: { id: held.id }, data: { merchantId } });
    return;
  }
  await tx.budgetMerchantAlias.create({
    data: { merchantId, kind: "exact", pattern, learned: true, addedByMemberId: memberId },
  });
}

/** The advisory lock every merchant write takes in turn (merchants.ts takes it too). */
export const MERCHANT_LOCK = 1826;
