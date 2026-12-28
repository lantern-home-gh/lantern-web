// receipts.ts: a transaction's receipt as a file under `receipts/`: the photo or PDF an AI import read, copied when its
// spending is applied, or one its payer uploads for it; served to whoever reads it, and swept once nothing names it.

// Receipts are BUD-8's; the files never join the photo library.

import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Temporal } from "@app/shared";
import { importFileName, importFilePath, receiveImportFile } from "../ai/files";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { NotFoundError } from "../errors";
import { uuidv7 } from "../ids";
import type { Principal } from "../principal";
import { budgetMember } from "./access";
import { lockEntry } from "./entries";

/** A receipt's stored name: the transaction's id and the import file's extension. */
const RECEIPT_NAME = /^[0-9a-f-]{36}\.(pdf|jpg|png|webp|gif)$/;

/**
 * Where a receipt is kept.
 *
 * @param name - Its stored name.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns Its path under `receipts/`.
 * @throws Error for a name that isn't one keepReceipt makes.
 */
export function receiptPath(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  if (!RECEIPT_NAME.test(name)) throw new Error(`${name} isn't a receipt's file.`);
  return path.join(env.APP_DATA_DIR ?? "/data", "receipts", name);
}

/**
 * The file an import kept for its spending, found by the import's id (`<id>.<ext>`), since a run replaces the
 * import's input once it has read the file.
 *
 * @param importId - The import.
 * @param env - The environment.
 * @returns The file's stored name, or null when there is none.
 */
export async function findImportFile(
  importId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string | null> {
  const files = await readdir(path.join(env.APP_DATA_DIR ?? "/data", "imports")).catch(
    () => [] as string[],
  );
  return (
    files.find((file) => file.startsWith(`${importId}.`) && !file.endsWith(".partial")) ?? null
  );
}

/**
 * Copies an import's file to be a transaction's receipt. Copied, not moved: one file can be the receipt of each
 * spending proposal applied from it, and the import's own copy goes once the apply is done.
 *
 * Side effects: creates `receipts/` and writes the file, readable by the app's user only.
 *
 * @param importFile - The import's stored file.
 * @param entryId - The transaction it's the receipt of.
 * @param env - The environment.
 * @returns The receipt's stored name.
 */
export async function keepReceipt(
  importFile: string,
  entryId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string> {
  const name = `${entryId}${path.extname(importFile)}`;
  const target = receiptPath(name, env);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  await copyFile(importFilePath(importFile, env), target);
  return name;
}

/**
 * Keeps a file its payer uploads as a transaction's receipt (BUD-8, #2038), replacing any it had: a transaction typed
 * or imported from a statement, with AI on or off. Judged by its bytes as Receipt… judges an import's
 * (`receiveImportFile`).
 *
 * The file is written under a new name before the row names it, so a reader never gets half a file and the old receipt
 * stays whole until the row moves on; the old file goes once the write commits, and a new one a failed write left
 * behind is swept a day on (sweepReceipts).
 *
 * Side effects: writes the file under `receipts/`, sets `budget_entry.receipt_file`, publishes a `budget_entry` notice,
 * and deletes the receipt it replaced.
 *
 * @param db - The database.
 * @param principal - The transaction's payer, an adult or admin.
 * @param entryId - The transaction.
 * @param upload - The request's body: the file's bytes.
 * @param env - The environment, for APP_DATA_DIR.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`; NotFoundError for a transaction unknown, deleted,
 *   or not in the caller's budget; ForbiddenError `payer_only` for someone with a share who didn't pay;
 *   ValidationFailedError `file_too_large` past 10 MB or `unsupported_file` for anything but a PDF, JPEG, PNG, WebP, or
 *   GIF.
 */
export async function attachReceipt(
  db: Db,
  principal: Principal,
  entryId: string,
  upload: ReadableStream<Uint8Array> | null,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  const memberId = await budgetMember(db, principal);
  // Checked before the file is read or written, so nobody but the payer puts a file on the disk.
  await db.$transaction(async (tx) => lockEntry(tx, entryId, memberId));
  const { bytes, kind } = await receiveImportFile(upload);
  const name = importFileName(uuidv7(), kind);
  const target = receiptPath(name, env);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const partial = `${target}.partial`;
  await writeFile(partial, bytes, { mode: 0o600 });
  await rename(partial, target);
  const replaced = await db.$transaction(async (tx) => {
    const before = await lockEntry(tx, entryId, memberId);
    await tx.budgetEntry.update({ where: { id: entryId }, data: { receiptFile: name } });
    await publishChange(tx, ["budget_entry"], [entryId]);
    return before.receiptFile;
  });
  if (replaced !== null) await rm(receiptPath(replaced, env), { force: true });
}

/** Each receipt's type by its extension, which the import's sniffing chose (`sniffImportFile`). */
const TYPES: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

/**
 * A transaction's receipt, for whoever reads the transaction: its payer, an adult with a share in it, or an adult a
 * budget with a share in it is shared with (BUD-1's reading, as the transactions lists give it).
 *
 * @param db - The database.
 * @param principal - An adult or admin.
 * @param entryId - The transaction.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns The receipt's bytes and type.
 * @throws As budgetMember: ForbiddenError, ConflictError `budget_off`; NotFoundError for a transaction that doesn't
 *   exist, is deleted, has no receipt, or that the person can't read, so a receipt's existence isn't told.
 */
export async function openReceipt(
  db: Db,
  principal: Principal,
  entryId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const memberId = await budgetMember(db, principal);
  const row = await db.budgetEntry.findUnique({
    where: { id: entryId },
    include: { shares: { select: { memberId: true } } },
  });
  const owners = [
    ...new Set([row?.paidByMemberId, ...(row?.shares ?? []).map((share) => share.memberId)]),
  ];
  const reads =
    owners.includes(memberId) ||
    (await db.budgetViewer.count({
      where: { memberId, budget: { memberId: { in: owners.filter((id) => id !== undefined) } } },
    })) > 0;
  const name = row?.deletedAt === null ? row.receiptFile : null;
  const bytes = name === null || !reads ? null : await readReceipt(name, env);
  if (name === null || bytes === null) {
    throw new NotFoundError("There is no such receipt.");
  }
  return { bytes, mimeType: TYPES[path.extname(name)] ?? "application/octet-stream" };
}

/**
 * A receipt's bytes.
 *
 * @param name - Its stored name.
 * @param env - The environment.
 * @returns The bytes, or null when the file is gone.
 */
async function readReceipt(
  name: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(receiptPath(name, env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Removes receipts no transaction names: those of transactions the purge removed, and copies a day old that an apply
 * made before failing to write its transaction.
 *
 * @param db - The database.
 * @param now - The current instant.
 * @param env - The environment.
 * @returns How many files went.
 * Side effects: deletes files under `receipts/`.
 */
export async function sweepReceipts(
  db: Db,
  now: Temporal.Instant,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<number> {
  const root = path.join(env.APP_DATA_DIR ?? "/data", "receipts");
  const files = (await readdir(root).catch(() => [] as string[])).filter((file) =>
    RECEIPT_NAME.test(file),
  );
  const named = new Set(
    (
      await db.budgetEntry.findMany({
        where: { receiptFile: { in: files } },
        select: { receiptFile: true },
      })
    ).map((row) => row.receiptFile),
  );
  const dayAgo = fromInstant(now.subtract({ hours: 24 }));
  let removed = 0;
  for (const file of files.filter((candidate) => !named.has(candidate))) {
    const changed = await stat(path.join(root, file)).then(
      (info) => info.mtime,
      () => null,
    );
    if (changed === null || changed >= dayAgo) continue;
    await rm(path.join(root, file), { force: true });
    removed += 1;
  }
  return removed;
}
