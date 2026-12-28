// transaction.ts: a serializable transaction, retried a few times on a serialization failure before it becomes a
// retryable 409, for writes whose checks read other rows that a concurrent write could invalidate.

// A read-committed one retried the same way on a deadlock, for writes that lock rows of two tables (products and their
// items).

import { ConflictError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import type { Db, Tx } from "./index";

/** How many times a change runs before a serialization failure reaches the client: the first try and four more. */
export const SERIALIZABLE_ATTEMPTS = 5;

export interface SerializableOptions {
  /** How many times to run the change; {@link SERIALIZABLE_ATTEMPTS} by default. */
  readonly attempts?: number;
  /** The pause before a retry, given the attempt that failed (1 for the first); jittered backoff by default. */
  readonly delayMs?: (attempt: number) => number;
}

/**
 * Runs a change under serializable isolation, so two concurrent changes can't both pass a check that each one's
 * write would invalidate.
 *
 * Postgres aborts one of two transactions whose reads and writes overlap even when, as is usual here, the second one
 * would still pass its checks if it simply ran again: two people adding events at the same moment, or a 25-event
 * burst from one client. So a serialization failure is retried, after a short pause that grows and is jittered so
 * the retries don't collide again in lockstep; only when every attempt fails does the client get the 409. Retrying
 * is safe because the change runs entirely inside the transaction, which Postgres rolled back: every caller's `run`
 * touches only `tx`, so it must stay free of side effects outside the database.
 *
 * @param db - The database client.
 * @param retryMessage - What the client is told when the change has to be retried.
 * @param run - The change; it may run more than once.
 * @param options - How many attempts, and how long to pause between them.
 * @returns What it returns.
 * @throws ConflictError (`retry`) when every attempt hit a serialization failure; the client may retry.
 */
export async function serializable<T>(
  db: Db,
  retryMessage: string,
  run: (tx: Tx) => Promise<T>,
  options: SerializableOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? SERIALIZABLE_ATTEMPTS;
  const delayMs = options.delayMs ?? backoff;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.$transaction(run, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!isSerializationFailure(error)) throw error;
      if (attempt >= attempts) throw new ConflictError(retryMessage, "retry");
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs(attempt));
      });
    }
  }
}

/**
 * Runs a change at read committed, retrying it on a deadlock as `serializable` retries a serialization failure. For
 * writes that lock rows of more than one table, products and list items (LST-10), where an ordering covers the usual
 * cases but three concurrent edits can still form a cycle; Postgres aborts one side with 40P01, which the driver
 * adapter reports as the same `TransactionWriteConflict`, and running it again succeeds. Retrying is safe for the
 * same reason: the change runs entirely inside the transaction, which Postgres rolled back.
 *
 * @param db - The database client.
 * @param retryMessage - What the client is told when the change has to be retried.
 * @param run - The change; it may run more than once.
 * @param options - How many attempts, and how long to pause between them.
 * @returns What it returns.
 * @throws ConflictError (`retry`) when every attempt deadlocked; the client may retry.
 */
export async function readCommitted<T>(
  db: Db,
  retryMessage: string,
  run: (tx: Tx) => Promise<T>,
  options: SerializableOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? SERIALIZABLE_ATTEMPTS;
  const delayMs = options.delayMs ?? backoff;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.$transaction(run, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      });
    } catch (error) {
      if (!isSerializationFailure(error)) throw error;
      if (attempt >= attempts) throw new ConflictError(retryMessage, "retry");
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs(attempt));
      });
    }
  }
}

/**
 * The default pause before a retry: 10 to 30 ms after the first failure, doubling each time, so five attempts wait
 * at most about 450 ms in all.
 *
 * @param attempt - The attempt that failed.
 * @returns Milliseconds.
 */
function backoff(attempt: number): number {
  return 10 * 2 ** (attempt - 1) * (1 + 2 * Math.random());
}

/**
 * Whether Postgres aborted a transaction for a serialization failure or a deadlock. Prisma reports either as P2034
 * through its own engine and as a `DriverAdapterError` with the kind `TransactionWriteConflict` through a driver
 * adapter (ours).
 *
 * @param error - What `$transaction` threw.
 * @returns True for a serialization failure.
 */
export function isSerializationFailure(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2034";
  return (
    error instanceof Error &&
    error.name === "DriverAdapterError" &&
    (error.cause as { kind?: unknown } | undefined)?.kind === "TransactionWriteConflict"
  );
}
