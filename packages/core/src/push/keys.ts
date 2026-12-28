// keys.ts: the household's VAPID key pair: made once, its private half kept encrypted, and replaced only by an admin's
// reset once that half can't be read under this APP_SECRET_KEY, since every subscription is bound to its public half.

import { nowInstant } from "@app/shared";
import { recordAudit } from "../audit";
import { decryptSecret, deriveKey, encryptSecret, SecretKeyMismatchError } from "../crypto";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { KeysUnreadableError } from "../errors";
import type { Principal } from "../principal";
import { generateVapidKeys, type VapidKeys } from "./vapid";

/** The purpose the private key's encryption key is derived for (crypto.ts). */
const KEY_PURPOSE = "vapid-private-key";

/** What the key pair needs from outside, so tests can give their own. */
export interface PushKeyDeps {
  /** `APP_SECRET_KEY`; the environment's by default. */
  readonly secret?: string;
}

/**
 * The derived key the private half is sealed under.
 *
 * @param deps - The secret.
 * @returns The key.
 * @throws Error when `APP_SECRET_KEY` isn't set.
 */
function sealingKey(deps: PushKeyDeps): Buffer {
  return deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
}

/**
 * Makes the household's key pair if there isn't one yet. The worker calls it at start (APP-4's "generated on first
 * start"), and the reads below call it too, in case a browser subscribes before the worker has run. Two at once make
 * one pair: the singleton's unique index lets the first insert win, and the other's is dropped.
 *
 * @param db - The database client.
 * @param deps - The secret the private key is encrypted with.
 * @returns Whether this call made the pair.
 * @throws Error when `APP_SECRET_KEY` isn't set.
 * Side effects: inserts the `push_key` row.
 */
export async function ensurePushKeys(db: Db, deps: PushKeyDeps = {}): Promise<boolean> {
  if ((await db.pushKey.count()) > 0) return false;
  const made = await generateVapidKeys();
  const { count } = await db.pushKey.createMany({
    data: [
      {
        publicKey: made.publicKey,
        privateKeyEncrypted: encryptSecret(sealingKey(deps), made.privateKey),
      },
    ],
    skipDuplicates: true,
  });
  return count > 0;
}

/**
 * The private half under `key`, or null when it was encrypted under another `APP_SECRET_KEY`. Any other failure, a
 * malformed value included, is thrown: only a key mismatch may lead to a new pair.
 *
 * @param key - The derived key.
 * @param row - The stored pair.
 * @param row.publicKey - Its public half.
 * @param row.privateKeyEncrypted - Its private half, encrypted.
 * @returns The pair, or null.
 * @throws Error when the value is malformed.
 */
function readPair(
  key: Buffer,
  row: { readonly publicKey: string; readonly privateKeyEncrypted: string },
): VapidKeys | null {
  try {
    return { publicKey: row.publicKey, privateKey: decryptSecret(key, row.privateKeyEncrypted) };
  } catch (error) {
    if (error instanceof SecretKeyMismatchError) return null;
    throw error;
  }
}

/**
 * The household's pair, made the first time.
 *
 * NOTE: a pair this `APP_SECRET_KEY` can't read, as after a restore under another key, is never replaced here, so a
 * due push can't replace it before anyone looks: putting the old key back brings everything back (#1942). Only
 * {@link replaceUnreadablePushKeys}, an admin's reset, replaces it. Reads use findFirst, not findUnique: Prisma batches
 * findUniques made in one tick into one query with `in`, which a Boolean unique (`singleton`) refuses (#1938).
 *
 * @param db - The database client.
 * @param deps - The secret.
 * @returns The pair.
 * @throws KeysUnreadableError when the pair was sealed under another key; Error when `APP_SECRET_KEY` isn't set or the
 *   stored value is malformed.
 * Side effects: as {@link ensurePushKeys}.
 */
export async function pushKeyPair(db: Db, deps: PushKeyDeps = {}): Promise<VapidKeys> {
  await ensurePushKeys(db, deps);
  const stored = await db.pushKey.findFirstOrThrow({ where: { singleton: true } });
  const pair = readPair(sealingKey(deps), stored);
  if (pair === null) throw new KeysUnreadableError("push");
  return pair;
}

/**
 * The public key, for a browser to subscribe with. It's read through {@link pushKeyPair}, so no browser subscribes to a
 * pair nothing can sign for.
 *
 * @param db - The database client.
 * @param deps - The secret.
 * @returns The key, uncompressed and base64url.
 * @throws KeysUnreadableError, or Error, as {@link pushKeyPair}.
 * Side effects: as {@link ensurePushKeys}.
 */
export async function pushPublicKey(db: Db, deps: PushKeyDeps = {}): Promise<string> {
  return (await pushKeyPair(db, deps)).publicKey;
}

/**
 * Whether the pair reads under this `APP_SECRET_KEY`, without making one: `none` before the worker's first start.
 *
 * @param db - The database client.
 * @param deps - The secret.
 * @returns The pair's state.
 * @throws Error when `APP_SECRET_KEY` isn't set or the stored value is malformed.
 */
export async function pushKeysState(
  db: Db,
  deps: PushKeyDeps = {},
): Promise<"ok" | "unreadable" | "none"> {
  const stored = await db.pushKey.findFirst({ where: { singleton: true } });
  if (stored === null) return "none";
  return readPair(sealingKey(deps), stored) === null ? "unreadable" : "ok";
}

/**
 * Replaces a pair this `APP_SECRET_KEY` can't read with a new one, for an admin who can't put the old key back. Every
 * subscription is marked `key_replaced_at`, since each was made with the old public half and push services would
 * refuse the new signature; each browser subscribes again, and its new subscription takes the marked one's prefs.
 *
 * NOTE: it holds the row `FOR UPDATE` and reads it again under the lock, so two resets at once make one pair, and a
 * pair that reads is never replaced.
 *
 * @param db - The database client.
 * @param actor - Who asked, for the audit log.
 * @param deps - The secret.
 * @returns Whether it replaced the pair.
 * @throws Error when `APP_SECRET_KEY` isn't set or the stored value is malformed.
 * Side effects: on a replacement, updates `push_key`, marks every `push_subscription` replaced, and audits
 *   `push.rotate_key`.
 */
export async function replaceUnreadablePushKeys(
  db: Db,
  actor: Principal | "system",
  deps: PushKeyDeps = {},
): Promise<boolean> {
  if ((await pushKeysState(db, deps)) !== "unreadable") return false;
  const key = sealingKey(deps);
  const made = await generateVapidKeys();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM push_key WHERE singleton FOR UPDATE`;
    const row = await tx.pushKey.findFirstOrThrow({ where: { singleton: true } });
    if (readPair(key, row) !== null) return false;
    await tx.pushKey.update({
      where: { singleton: true },
      data: { publicKey: made.publicKey, privateKeyEncrypted: encryptSecret(key, made.privateKey) },
    });
    // Marked rather than deleted, so each browser's new subscription takes its prefs (#1942).
    const { count } = await tx.pushSubscription.updateMany({
      where: { keyReplacedAt: null },
      data: { keyReplacedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal: actor,
      action: "push.rotate_key",
      entity: "push_key",
      entityId: row.id,
      diff: { subscriptionsReplaced: count },
    });
    return true;
  });
}
