// notify.ts: publishes a change notice from inside a transaction (SPEC Section 4.4).

// `pg_notify` is transactional: Postgres delivers the notice when the transaction commits and drops it on rollback, so
// a client never hears about a write that didn't happen, and never before it can read it.

import { changeNoticeSchema, type ChangeEntity, type ChangeNotice } from "@app/shared";
import type { Tx } from "../db";

/** The Postgres channel every process LISTENs on. */
export const CHANGE_CHANNEL = "lantern_changes";

/**
 * Postgres refuses NOTIFY payloads of 8000 bytes or more. A notice that would exceed it keeps the entities and drops
 * the ids; clients then refetch everything of those entities, which is still correct.
 */
export const MAX_PAYLOAD_BYTES = 7999;

/**
 * Encodes a notice as the channel payload, within Postgres's size limit.
 *
 * @param entities - What changed.
 * @param ids - The changed records' ids, kept only when the payload stays under the limit.
 * @returns The JSON text.
 */
export function encodeChangeNotice(
  entities: readonly ChangeEntity[],
  ids: readonly string[] = [],
): string {
  const unique = [...new Set(entities)];
  const full: ChangeNotice =
    ids.length === 0 ? { entities: unique } : { entities: unique, ids: [...ids] };
  const text = JSON.stringify(full);
  if (Buffer.byteLength(text, "utf8") <= MAX_PAYLOAD_BYTES) return text;
  return JSON.stringify({ entities: unique } satisfies ChangeNotice);
}

/**
 * Decodes a channel payload.
 *
 * @param payload - The text a LISTEN delivered.
 * @returns The notice, or `null` for text that isn't one (another writer on the channel, or an older format).
 */
export function decodeChangeNotice(payload: string): ChangeNotice | null {
  try {
    const result = changeNoticeSchema.safeParse(JSON.parse(payload));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * Publishes a notice when the transaction commits.
 *
 * @param tx - The transaction the write happened in; the notice goes with it.
 * @param entities - What changed.
 * @param ids - The changed records' ids (dropped when they don't fit).
 * @returns Resolves once the NOTIFY is queued in the transaction.
 *
 * Side effects: `pg_notify` on {@link CHANGE_CHANNEL} at commit.
 */
export async function publishChange(
  tx: Tx,
  entities: readonly ChangeEntity[],
  ids: readonly string[] = [],
): Promise<void> {
  await tx.$executeRaw`SELECT pg_notify(${CHANGE_CHANNEL}, ${encodeChangeNotice(entities, ids)})`;
}
