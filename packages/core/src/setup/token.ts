// token.ts: the first-run setup token, the one thing that stops whoever reaches a fresh public instance first from
// claiming it.

// Either the operator's APP_SETUP_TOKEN, or one generated on the first start and kept, encrypted, until setup
// completes, so a restart and the lantern-admin CLI see the same token.

import { Prisma } from "../generated/prisma/client";
import {
  decryptSecret,
  deriveKey,
  encryptSecret,
  randomToken,
  secretsEqual,
  sha256Hex,
} from "../crypto";
import type { Db } from "../db";
import { householdExists } from "../household/household";

/** What the token logic reads from the environment; `process.env` fits. */
export interface SetupEnv {
  readonly APP_SETUP_TOKEN?: string | undefined;
  readonly APP_SECRET_KEY?: string | undefined;
  readonly [other: string]: string | undefined;
}

/** Where the token comes from: the environment, or the server log (a generated one). */
export type SetupTokenSource = "env" | "log";

/** The key purpose the stored token is encrypted under. */
const PURPOSE = "setup-token";

/**
 * Where people find the setup token on this installation.
 *
 * @param env - The settings.
 * @returns `env` when `APP_SETUP_TOKEN` is set, else `log`.
 */
export function setupTokenSource(env: SetupEnv): SetupTokenSource {
  return envToken(env) === undefined ? "log" : "env";
}

/**
 * Makes sure a setup token exists while setup is incomplete, and returns it so the web process can log it.
 *
 * @param db - The database client.
 * @param env - The settings.
 * @returns The token and its source, or `null` once setup is complete (a household exists). With `APP_SETUP_TOKEN`
 *   nothing is stored. Otherwise the stored token is decrypted and returned, or a new one is generated and stored.
 * @throws Error when a stored token can't be decrypted: `APP_SECRET_KEY` changed since it was generated. Delete the
 *   `setup_token` row to get a new one.
 * Side effect: may insert the `setup_token` row.
 */
export async function ensureSetupToken(
  db: Db,
  env: SetupEnv,
): Promise<{ token: string; source: SetupTokenSource } | null> {
  if (await householdExists(db)) return null;
  const fromEnv = envToken(env);
  if (fromEnv !== undefined) return { token: fromEnv, source: "env" };

  const key = deriveKey(env.APP_SECRET_KEY ?? "", PURPOSE);
  // findFirst, not findUnique: see the note in household/household.ts.
  const existing = await db.setupToken.findFirst({ where: { singleton: true } });
  if (existing !== null) {
    return { token: decryptSecret(key, existing.tokenEncrypted), source: "log" };
  }

  const token = randomToken(32);
  try {
    await db.setupToken.create({
      data: { tokenHash: sha256Hex(token), tokenEncrypted: encryptSecret(key, token) },
    });
    return { token, source: "log" };
  } catch (error) {
    // Two web processes starting at once both found no row; the second insert fails on the primary key, and the
    // first one's token is the one to use.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const row = await db.setupToken.findFirstOrThrow({ where: { singleton: true } });
      return { token: decryptSecret(key, row.tokenEncrypted), source: "log" };
    }
    throw error;
  }
}

/**
 * Checks a token offered by a setup request, in constant time.
 *
 * @param db - The database client.
 * @param env - The settings.
 * @param offered - What the request sent.
 * @returns True when it matches `APP_SETUP_TOKEN`, or the hash of the stored generated token. False when neither
 *   exists: nothing can be set up until the web process has generated one.
 */
export async function verifySetupToken(db: Db, env: SetupEnv, offered: string): Promise<boolean> {
  const fromEnv = envToken(env);
  if (fromEnv !== undefined) return secretsEqual(offered, fromEnv);
  const stored = await db.setupToken.findFirst({ where: { singleton: true } });
  if (stored === null) return false;
  return secretsEqual(sha256Hex(offered), stored.tokenHash);
}

/**
 * `APP_SETUP_TOKEN`, trimmed, or `undefined` when empty: an empty variable in `.env` means "generate one".
 *
 * @param env - The settings.
 * @returns The configured token, if any.
 */
function envToken(env: SetupEnv): string | undefined {
  const token = env.APP_SETUP_TOKEN?.trim() ?? "";
  return token === "" ? undefined : token;
}
