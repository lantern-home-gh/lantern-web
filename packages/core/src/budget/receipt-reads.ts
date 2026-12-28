// receipt-reads.ts: a receipt read by the AI for a transaction that's already there, so its editor can offer what the
// receipt says before anything about the transaction changes.

// BUD-8 (#2039, docs/decisions/2037-receipt-for-a-transaction.md).

import type { AiImport } from "@app/shared";
import { queueFileImport, type ImportDependencies } from "../ai/imports";
import { requireLlmClient } from "../ai/provider";
import type { Db } from "../db";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { lockEntry } from "./entries";

/**
 * Starts the AI's read of a receipt for a transaction its caller paid: an import that names the transaction, run by the
 * worker as any import is, whose first spending the transaction's editor compares with its form. Nothing about the
 * transaction changes here: its editor keeps the receipt (attachReceipt) and any change on Save. The read is its
 * starter's alone, and is never listed or applied as an import (mayReadImport, listAiImports, applyAiImport).
 *
 * Side effects: as queueFileImport: the file under `imports/`, an `ai_import` row and notice, and a queued run.
 *
 * @param db - The database.
 * @param principal - The transaction's payer, an adult or admin.
 * @param entryId - The transaction.
 * @param upload - The request's body: the file's bytes.
 * @param deps - The provider's dependencies, the queue, and the environment.
 * @returns The import, queued.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`; NotFoundError for a transaction unknown, deleted,
 *   or not in the caller's budget; ForbiddenError `payer_only` for someone with a share who didn't pay; ConflictError
 *   `ai_off` with the provider at None, or `images_unsupported` for a photo the model can't read; ValidationFailedError
 *   `file_too_large` past 10 MB or `unsupported_file` for anything but a PDF, JPEG, PNG, WebP, or GIF.
 */
export async function startReceiptRead(
  db: Db,
  principal: Principal,
  entryId: string,
  upload: ReadableStream<Uint8Array> | null,
  deps: ImportDependencies = {},
): Promise<AiImport> {
  const memberId = await budgetMember(db, principal);
  // Checked before the file is read, so nobody but the payer sends a transaction's receipt to the provider.
  await db.$transaction(async (tx) => lockEntry(tx, entryId, memberId));
  await requireLlmClient(db, deps);
  return queueFileImport(db, principal, upload, entryId, deps);
}
