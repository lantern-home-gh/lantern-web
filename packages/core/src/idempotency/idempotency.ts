// idempotency.ts: stored outcomes of mutations (SPEC Sections 4.5 and 7).

// A request that carries an Idempotency-Key runs once per principal; a retry, a double tap, or an offline replay gets
// the stored answer back instead of a second write.

import { createHmac } from "node:crypto";
import { IDEMPOTENCY_TTL_DAYS, Temporal, nowInstant } from "@app/shared";
import { deriveKey } from "../crypto";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { ValidationFailedError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import type { Logger } from "../logger";
import { describePrincipal, type Principal } from "../principal";

/** What is stored for a key: enough to send the same answer again. */
export interface StoredResponse {
  readonly status: number;
  readonly contentType: string | null;
  /** The JSON body, or `null` for an empty one. */
  readonly body: unknown;
}

/** Which request a key belongs to. */
export interface IdempotencyScope {
  /** `user:<id>` or `device:<id>`. */
  readonly principalId: string;
  readonly key: string;
  /** The request's fingerprint, from {@link fingerprintRequest}. */
  readonly requestHash: string;
}

/**
 * This process's id, written into every placeholder it claims. Lantern runs one web process (one image, three roles,
 * one `web`; SPEC Section 4), so a placeholder claimed under another id belongs to a process that has stopped: a
 * deploy, an upgrade, or a crash cut its run off. Such a placeholder is taken over at once, as the rollback of the
 * run's transaction used to free it before #1340, so the offline queue's next attempt runs without waiting out
 * {@link RUN_BUDGET_MS}. Were two web processes ever to share a database, one could take over the other's live run and
 * run its mutation twice; this id is the place to revisit then.
 */
const PROCESS_ID = uuidv7();

/**
 * How long one of this process's own placeholders may stand before another attempt takes it over. A run that ended
 * without storing its outcome or removing its placeholder (the database failed just then) would otherwise leave its key
 * answering `idempotency_pending` for the week it's kept.
 *
 * A takeover while the run is still going runs the mutation twice, so the budget is set by the clients that send a key
 * twice, which is only the offline queue (`useApiMutation` makes a key per `mutate` call and doesn't retry, so a slow
 * AI read never meets a duplicate). The queue's writes are short, well under the 30 seconds it gives each attempt
 * (`ATTEMPT_TIMEOUT_MS` in the web app), and it retries `idempotency_pending` for about 10 minutes (`SERVER_RETRIES`):
 * the budget is far above the one and under the other, so a queued write left behind still lands.
 */
const RUN_BUDGET_MS = 2 * 60_000;

/** The purpose {@link fingerprintRequest}'s key is derived for. */
const FINGERPRINT_PURPOSE = "idempotency-fingerprint";

/** The fingerprint's key, derived once per secret rather than per request. */
let fingerprintKey: { readonly key: Buffer; readonly secret: string } | null = null;

/** What {@link withIdempotency} reports with. */
export interface IdempotencyOptions {
  /**
   * Told when a placeholder can't be removed, an outcome can't be stored, or a run outlasted its claim; the answer goes
   * out regardless.
   */
  readonly logger?: Logger;
}

/**
 * The principal part of a key's scope.
 *
 * @param principal - Who sends the request.
 * @returns `user:<id>` or `device:<id>`, or `null` for an anonymous request, which has no scope to keep a key in.
 */
export function idempotencyPrincipal(principal: Principal): string | null {
  return principal.kind === "anonymous" ? null : describePrincipal(principal);
}

/**
 * A request's fingerprint: the same key with a different request is a client bug, not a retry.
 *
 * It's an HMAC under a key derived from `APP_SECRET_KEY`, not a bare hash: the body can be a PIN or a password, and a
 * plain SHA-256 kept for a week (and in every backup taken meanwhile) let anyone holding the database try every
 * 4-to-6-digit PIN in under a second, and try passwords far faster than their scrypt hashes allow (#1355).
 *
 * @param method - The HTTP method.
 * @param path - The path with its query.
 * @param body - The raw body text.
 * @param secret - `APP_SECRET_KEY`, the environment's by default.
 * @returns HMAC-SHA256 hex.
 * @throws Error when `APP_SECRET_KEY` is unset.
 */
export function fingerprintRequest(
  method: string,
  path: string,
  body: string,
  secret: string = process.env.APP_SECRET_KEY ?? "",
): string {
  if (fingerprintKey?.secret !== secret) {
    fingerprintKey = { secret, key: deriveKey(secret, FINGERPRINT_PURPOSE) };
  }
  return createHmac("sha256", fingerprintKey.key)
    .update(`${method}\n${path}\n${body}`)
    .digest("hex");
}

/**
 * Runs a mutation once for its key.
 *
 * The placeholder row (status 0) is committed first and claims the key; the mutation then runs outside any
 * transaction, and its outcome is stored with a plain update. No transaction is held across the run, so a slow one
 * (a local model taking minutes) neither times out after its writes committed nor holds a second pool connection
 * while it waits (#1340). A duplicate that finds the placeholder is told to try again (`idempotency_pending`), unless
 * the placeholder's run is presumed dead and the duplicate takes the key over: one another process claimed (see
 * {@link PROCESS_ID}), or one of this process's older than {@link RUN_BUDGET_MS}. The placeholder's `created_at` is the
 * claim: the store and the release match it, so a run that was taken over can't overwrite or remove the newer claim. A
 * run that returns `null` (nothing worth storing, such as a 500) or throws removes its placeholder, so the client's
 * retry runs again. A failure storing the outcome after the mutation ran still answers with the fresh outcome; the
 * placeholder then goes stale after the run budget.
 *
 * @param db - The database client.
 * @param scope - The principal, key, and fingerprint.
 * @param run - The mutation; it runs at most once per key while its claim stands.
 * @param options - The logger.
 * @returns The outcome and whether it was replayed; `response` is `null` only when `run` returned `null`.
 * @throws ValidationFailedError `idempotency_mismatch` when the key was used for a different request, or
 *   `idempotency_pending` while an earlier attempt with the key is still running; whatever `run` throws.
 *
 * Side effects: writes and deletes `idempotency_key` rows; logs a failed store or release, and a run whose claim was
 *   taken over before it finished.
 */
export async function withIdempotency(
  db: Db,
  scope: IdempotencyScope,
  run: () => Promise<StoredResponse | null>,
  options: IdempotencyOptions = {},
): Promise<{ readonly replayed: boolean; readonly response: StoredResponse | null }> {
  const claim = await claimKey(db, scope);
  if (!(claim instanceof Date)) return { replayed: true, response: claim };
  const mine = { principalId: scope.principalId, key: scope.key, statusCode: 0, createdAt: claim };
  let outcome: StoredResponse | null;
  try {
    outcome = await run();
  } catch (error) {
    await releaseKey(db, mine, options.logger);
    throw error;
  }
  if (outcome === null) {
    await releaseKey(db, mine, options.logger);
    return { replayed: false, response: null };
  }
  try {
    const stored = await db.idempotencyKey.updateMany({
      where: mine,
      data: {
        statusCode: outcome.status,
        response: {
          contentType: outcome.contentType,
          body: outcome.body === undefined ? null : (outcome.body as Prisma.InputJsonValue),
        },
      },
    });
    if (stored.count === 0) {
      // Another attempt took the key over while this run went on, so the mutation ran twice. Logged, since nothing
      // else would show that a run outlasted its budget.
      options.logger?.warn(
        { key: scope.key },
        "An idempotent run outlasted its claim and was taken over; its outcome wasn't stored",
      );
    }
  } catch (error) {
    // The mutation's writes are committed; answering 500 now would only make the client retry a write that landed.
    options.logger?.error({ err: error, key: scope.key }, "Couldn't store an idempotent outcome");
  }
  return { replayed: false, response: outcome };
}

/**
 * Claims a key for a run, or reads the outcome already stored for it.
 *
 * @param db - The database client.
 * @param scope - The principal, key, and fingerprint.
 * @returns The claim's `created_at`, which the store and the release match, or the stored outcome to replay.
 * @throws ValidationFailedError `idempotency_mismatch` or `idempotency_pending`, as {@link withIdempotency} says.
 *
 * Side effects: inserts the placeholder row, or takes over one whose run is presumed dead.
 */
async function claimKey(db: Db, scope: IdempotencyScope): Promise<Date | StoredResponse> {
  const now = nowInstant();
  const claimedAt = fromInstant(now);
  try {
    await db.idempotencyKey.create({
      data: {
        principalId: scope.principalId,
        key: scope.key,
        requestHash: scope.requestHash,
        statusCode: 0,
        response: { claimedBy: PROCESS_ID },
        // The app's clock, not the database's default, so the staleness check below compares one clock with itself.
        createdAt: claimedAt,
      },
    });
    return claimedAt;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      throw error;
    }
  }
  const where = { principalId_key: { principalId: scope.principalId, key: scope.key } };
  const stored = await db.idempotencyKey.findUnique({ where });
  // A different request under the key is refused whether its run finished or not, so a client bug can't take over a
  // placeholder and leave the request it belongs to refused as a mismatch.
  if (stored !== null && stored.requestHash !== scope.requestHash) {
    throw new ValidationFailedError(
      "This Idempotency-Key was already used for a different request.",
      "idempotency_mismatch",
    );
  }
  if (stored !== null && stored.statusCode !== 0) {
    const saved = stored.response as { contentType: string | null; body: unknown };
    return { status: stored.statusCode, contentType: saved.contentType, body: saved.body };
  }
  if (stored !== null && runPresumedDead(stored, now)) {
    // Matching the old claim's time makes the takeover a compare-and-set: of several duplicates that find the same
    // dead claim, one takes it, and the others are told to try again.
    const taken = await db.idempotencyKey.updateMany({
      where: {
        principalId: scope.principalId,
        key: scope.key,
        statusCode: 0,
        createdAt: stored.createdAt,
      },
      data: { response: { claimedBy: PROCESS_ID }, createdAt: claimedAt },
    });
    if (taken.count === 1) return claimedAt;
  }
  // The first attempt is still running, or removed its placeholder between our insert and this read: either way the
  // client's retry gets the outcome, or runs the mutation itself.
  throw new ValidationFailedError(
    "This request is still being processed; try again.",
    "idempotency_pending",
  );
}

/** A placeholder's claim, as read back: who wrote it (`response.claimedBy`) and when. */
interface PlaceholderClaim {
  readonly response: Prisma.JsonValue;
  readonly createdAt: Date;
}

/**
 * Whether a placeholder's run can no longer store its outcome: another process claimed it, and so has stopped (see
 * {@link PROCESS_ID}), or this process claimed it longer ago than {@link RUN_BUDGET_MS}.
 *
 * @param placeholder - The placeholder's claim.
 * @param now - The current instant.
 * @returns True when the key may be taken over.
 */
function runPresumedDead(placeholder: PlaceholderClaim, now: Temporal.Instant): boolean {
  const { response } = placeholder;
  const claimant =
    typeof response === "object" && response !== null && !Array.isArray(response)
      ? response.claimedBy
      : undefined;
  if (claimant !== PROCESS_ID) return true;
  return (
    Temporal.Instant.compare(
      toInstant(placeholder.createdAt),
      now.subtract({ milliseconds: RUN_BUDGET_MS }),
    ) < 0
  );
}

/**
 * Removes a run's placeholder, so the client's retry runs the mutation again. A failure is logged, not thrown: the
 * caller's own answer matters more, and the placeholder goes stale after the run budget.
 *
 * @param db - The database client.
 * @param mine - The placeholder as claimed, matched so a claim taken over since stays.
 * @param logger - Told of a failure.
 *
 * Side effects: deletes the placeholder row.
 */
async function releaseKey(
  db: Db,
  mine: Prisma.IdempotencyKeyWhereInput,
  logger: Logger | undefined,
): Promise<void> {
  try {
    await db.idempotencyKey.deleteMany({ where: mine });
  } catch (error) {
    logger?.error({ err: error }, "Couldn't release an idempotency key");
  }
}

/**
 * Deletes keys older than the retention window.
 *
 * @param db - The database client.
 * @param now - The current instant; defaults to now.
 * @returns How many were removed.
 *
 * Side effects: deletes from `idempotency_key`.
 */
export async function purgeIdempotencyKeys(
  db: Db,
  now: Temporal.Instant = nowInstant(),
): Promise<number> {
  const result = await db.idempotencyKey.deleteMany({
    where: { createdAt: { lt: fromInstant(now.subtract({ hours: IDEMPOTENCY_TTL_DAYS * 24 })) } },
  });
  return result.count;
}
