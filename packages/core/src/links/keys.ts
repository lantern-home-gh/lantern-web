// keys.ts: this household's signing key for links: made on first use, its private half encrypted with crypto.ts, as
// the VAPID key is, and replaced only by an admin's reset once that half can't be read under this APP_SECRET_KEY.

// Linked households hold its public half, so a replacement means linking again (#1938, #1942).

import type { webcrypto } from "node:crypto";
import { nowInstant } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey, encryptSecret, SecretKeyMismatchError } from "../crypto";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { KeysUnreadableError } from "../errors";
import type { Principal } from "../principal";
import { generateLinkKeyPair, importLinkPrivateKey } from "./signing";

/** The key purpose for the link key (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
const KEY_PURPOSE = "link-key";

/** APP_SECRET_KEY, which the private key's encryption comes from; the environment's by default. */
export interface LinkKeyDeps {
  readonly secret?: string;
}

/** The pair, readable under this `APP_SECRET_KEY`. */
interface UsableLinkKey {
  /** Raw and base64url. */
  readonly publicKey: string;
  /** PKCS #8 and base64url, decrypted. */
  readonly privateKey: string;
}

/**
 * The derived key the private half is sealed under.
 *
 * @param deps - The secret.
 * @returns The key.
 * @throws Error when `APP_SECRET_KEY` isn't set.
 */
function sealingKey(deps: LinkKeyDeps): Buffer {
  return deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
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
): UsableLinkKey | null {
  try {
    return { publicKey: row.publicKey, privateKey: decryptSecret(key, row.privateKeyEncrypted) };
  } catch (error) {
    if (error instanceof SecretKeyMismatchError) return null;
    throw error;
  }
}

/**
 * The household's pair, made the first time (two processes at once make one, the insert skipping a second).
 *
 * NOTE: a pair this `APP_SECRET_KEY` can't read, as after a restore under another key, is never replaced here, so a
 * background job can't replace it before anyone looks: putting the old key back brings everything back (#1942). Only
 * {@link replaceUnreadableLinkKey}, an admin's reset, replaces it. Reads use findFirst, not findUnique: Prisma batches
 * findUniques made in one tick into one query with `in`, which a Boolean unique (`singleton`) refuses (#1938).
 *
 * @param db - The database client.
 * @param deps - The secret.
 * @returns The pair.
 * @throws KeysUnreadableError when the pair was sealed under another key; Error when `APP_SECRET_KEY` isn't set or the
 *   stored value is malformed.
 * Side effects: inserts the `link_key` row the first time.
 */
async function usableLinkKey(db: Db, deps: LinkKeyDeps): Promise<UsableLinkKey> {
  const key = sealingKey(deps);
  let stored = await db.linkKey.findFirst({ where: { singleton: true } });
  if (stored === null) {
    const made = await generateLinkKeyPair();
    await db.linkKey.createMany({
      data: [
        { publicKey: made.publicKey, privateKeyEncrypted: encryptSecret(key, made.privateKey) },
      ],
      skipDuplicates: true,
    });
    stored = await db.linkKey.findFirstOrThrow({ where: { singleton: true } });
  }
  const pair = readPair(key, stored);
  if (pair === null) throw new KeysUnreadableError("links");
  return pair;
}

/**
 * Whether the pair reads under this `APP_SECRET_KEY`, without making one: `none` before the household's first link.
 *
 * @param db - The database client.
 * @param deps - The secret.
 * @returns The pair's state.
 * @throws Error when `APP_SECRET_KEY` isn't set or the stored value is malformed.
 */
export async function linkKeyState(
  db: Db,
  deps: LinkKeyDeps = {},
): Promise<"ok" | "unreadable" | "none"> {
  const stored = await db.linkKey.findFirst({ where: { singleton: true } });
  if (stored === null) return "none";
  return readPair(sealingKey(deps), stored) === null ? "unreadable" : "ok";
}

/**
 * Replaces a pair this `APP_SECRET_KEY` can't read with a new one, for an admin who can't put the old key back. Every
 * link made with the old pair is marked `relink_needed_at`, since its peer would refuse what the new one signs.
 *
 * NOTE: it holds the row `FOR UPDATE` and reads it again under the lock, so two resets at once make one pair, and a
 * pair that reads is never replaced.
 *
 * @param db - The database client.
 * @param actor - Who asked, for the audit log.
 * @param deps - The secret.
 * @returns Whether it replaced the pair.
 * @throws Error when `APP_SECRET_KEY` isn't set or the stored value is malformed.
 * Side effects: on a replacement, updates `link_key`, sets every link's `relink_needed_at`, audits `link.rotate_key`,
 *   and publishes `link` notices.
 */
export async function replaceUnreadableLinkKey(
  db: Db,
  actor: Principal | "system",
  deps: LinkKeyDeps = {},
): Promise<boolean> {
  if ((await linkKeyState(db, deps)) !== "unreadable") return false;
  const key = sealingKey(deps);
  const made = await generateLinkKeyPair();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM link_key WHERE singleton FOR UPDATE`;
    const row = await tx.linkKey.findFirstOrThrow({ where: { singleton: true } });
    if (readPair(key, row) !== null) return false;
    await tx.linkKey.update({
      where: { singleton: true },
      data: { publicKey: made.publicKey, privateKeyEncrypted: encryptSecret(key, made.privateKey) },
    });
    const links = await tx.link.findMany({ where: { relinkNeededAt: null }, select: { id: true } });
    const ids = links.map((link) => link.id);
    await tx.link.updateMany({
      where: { id: { in: ids } },
      data: { relinkNeededAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal: actor,
      action: "link.rotate_key",
      entity: "link_key",
      entityId: row.id,
      diff: { linksToRelink: ids.length },
    });
    if (ids.length > 0) await publishChange(tx, ["link"], ids);
    return true;
  });
}

/**
 * The public half, for an invitation or a handshake.
 *
 * @param db - The database client.
 * @param deps - The secret.
 * @returns The public key, raw and base64url.
 * @throws KeysUnreadableError, or Error, as {@link usableLinkKey}.
 * Side effects: as {@link usableLinkKey}.
 */
export async function linkPublicKey(db: Db, deps: LinkKeyDeps = {}): Promise<string> {
  return (await usableLinkKey(db, deps)).publicKey;
}

/**
 * The private key, for signing.
 *
 * @param db - The database client.
 * @param deps - The secret it's encrypted with.
 * @returns The key.
 * @throws KeysUnreadableError, or Error, as {@link usableLinkKey}.
 * Side effects: as {@link usableLinkKey}.
 */
export async function linkPrivateKey(db: Db, deps: LinkKeyDeps = {}): Promise<webcrypto.CryptoKey> {
  return importLinkPrivateKey((await usableLinkKey(db, deps)).privateKey);
}
