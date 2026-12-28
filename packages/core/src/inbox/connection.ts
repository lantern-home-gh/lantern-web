// connection.ts: the household's inbox connection: a mailbox tested and saved with its app password encrypted,
// read back without the password, and removed.

// The password is a secret (anyone holding it can read the mailbox), so it is encrypted at rest and never leaves the
// server: not in a response, the audit log, a change notice, or the export.

import { inboxErrorCodeSchema, type InboxConnect, type InboxConnectionView } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey, encryptSecret } from "../crypto";
import type { Db } from "../db";
import { toInstant } from "../db/dates";
import { UnavailableError, ValidationFailedError } from "../errors";
import { checkMailbox, type CheckMailbox, type MailboxCheck } from "../integrations/imap/client";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** The key purpose for the mailbox's password (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
const KEY_PURPOSE = "inbox-password";

/** What the inbox functions depend on; tests replace both. */
export interface InboxDependencies {
  /** Tests the mailbox; tests pass a fake. */
  readonly check?: CheckMailbox;
  /** APP_SECRET_KEY, which the password's encryption comes from; the environment's by default. */
  readonly secret?: string;
}

/** The columns a connection is shown from: never the password. */
const VIEW_SELECT = {
  id: true,
  host: true,
  port: true,
  security: true,
  username: true,
  folder: true,
  extraSenders: true,
  lastCheckedAt: true,
  errorCode: true,
} as const;

/** A row as {@link VIEW_SELECT} reads it. */
interface ViewRow {
  readonly host: string;
  readonly port: number;
  readonly security: InboxConnectionView["security"];
  readonly username: string;
  readonly folder: string;
  readonly extraSenders: string[];
  readonly lastCheckedAt: Date | null;
  readonly errorCode: string | null;
}

/**
 * A connection as Settings shows it.
 *
 * @param row - The row, without its password.
 * @returns The connection.
 */
function toView(row: ViewRow): InboxConnectionView {
  return {
    host: row.host,
    port: row.port,
    security: row.security,
    username: row.username,
    folder: row.folder,
    extraSenders: row.extraSenders,
    lastCheckedAt: row.lastCheckedAt === null ? null : toInstant(row.lastCheckedAt),
    errorCode: inboxErrorCodeSchema.nullable().catch(null).parse(row.errorCode),
  };
}

/**
 * The connection, without its password.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The connection, or null while no mailbox is connected.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function getInboxConnection(
  db: Db,
  principal: Principal,
): Promise<InboxConnectionView | null> {
  authorize(principal, "settings.manage");
  const row = await db.inboxMailbox.findUnique({ where: { singleton: true }, select: VIEW_SELECT });
  return row === null ? null : toView(row);
}

/**
 * The stored password, decrypted, for a test of `input`, which must name the same server, port, security, and login.
 *
 * The password goes only to the server it was entered for: another host, port, or login needs it entered again, so a
 * request from an admin's session alone can't send it to a server of its choosing, and a change of security can't send
 * it in the clear. A new folder or new extra senders keep it.
 *
 * @param db - The database client.
 * @param key - The encryption key.
 * @param input - The mailbox it is for.
 * @returns The password, or null for no connection, another server or login, or a password encrypted under another
 *   APP_SECRET_KEY, which the admin then enters again.
 */
async function storedPassword(db: Db, key: Buffer, input: InboxConnect): Promise<string | null> {
  const row = await db.inboxMailbox.findUnique({ where: { singleton: true } });
  if (
    row?.host !== input.host ||
    row.port !== input.port ||
    row.security !== input.security ||
    row.username !== input.username
  ) {
    return null;
  }
  try {
    return decryptSecret(key, row.passwordEncrypted);
  } catch {
    return null;
  }
}

/**
 * Tests a mailbox, then saves it over any there was (EML-1).
 *
 * Where the watcher starts: for a new mailbox, a new folder, or a folder whose UIDVALIDITY changed, at the newest
 * message, so connecting doesn't import the mailbox's history; for the same folder, where it had got to, so saving
 * other changes (the extra senders, a new password) skips no mail that arrived meanwhile.
 *
 * Network calls: one IMAP session (`checkMailbox`). Side effects: upserts the `inbox_mailbox` row with the password
 * encrypted and its error cleared; audits `inbox.connect` with the server, login, and folder, never the password;
 * publishes an `inbox` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param input - The mailbox, and its password; without one, the stored password is tested and kept, for the same
 *   server, port, security, and login only.
 * @param deps - The check and the secret.
 * @returns The connection, without its password.
 * @throws ForbiddenError for anyone but an admin; ValidationFailedError `password_required` without a password to use,
 *   or with an `INBOX_ERROR_CODES` code (`inbox_unauthorized`, `inbox_unreachable`, ...) when the test fails.
 */
export async function connectInbox(
  db: Db,
  principal: Principal,
  input: InboxConnect,
  deps: InboxDependencies = {},
): Promise<InboxConnectionView> {
  authorize(principal, "settings.manage");
  const key = deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
  const { password: entered, ...mailbox } = input;
  const password = entered ?? (await storedPassword(db, key, input));
  if (password === null) {
    throw new ValidationFailedError("Enter the mailbox's app password.", "password_required");
  }
  let check: MailboxCheck;
  try {
    check = await (deps.check ?? checkMailbox)({ ...mailbox, password });
  } catch (error) {
    // The server or login the admin entered is at fault, so it is a 422 with the code rather than a 502.
    if (error instanceof UnavailableError) {
      throw new ValidationFailedError(error.message, error.code);
    }
    throw error;
  }
  const data = {
    ...mailbox,
    passwordEncrypted: encryptSecret(key, password),
    failures: 0,
    errorCode: null,
  };
  const start = { uidValidity: check.uidValidity, lastUid: BigInt(Math.max(check.uidNext - 1, 0)) };
  return db.$transaction(async (tx) => {
    const before = await tx.inboxMailbox.findUnique({ where: { singleton: true } });
    const sameFolder =
      before?.host === mailbox.host &&
      before.username === mailbox.username &&
      before.folder === mailbox.folder &&
      before.uidValidity === check.uidValidity;
    const row = await tx.inboxMailbox.upsert({
      where: { singleton: true },
      // With the singleton in both, Prisma upserts with ON CONFLICT, so two first connections at once make one row.
      create: { ...data, ...start, singleton: true },
      // Left out for the same folder, so the watcher's progress written meanwhile stands.
      update: sameFolder ? data : { ...data, ...start },
      select: VIEW_SELECT,
    });
    await recordAudit(tx, {
      principal,
      action: "inbox.connect",
      entity: "inbox_mailbox",
      entityId: row.id,
      diff: {
        host: mailbox.host,
        port: mailbox.port,
        security: mailbox.security,
        username: mailbox.username,
        folder: mailbox.folder,
        extraSenders: mailbox.extraSenders.length,
        newPassword: entered !== undefined,
      },
    });
    await publishChange(tx, ["inbox"], [row.id]);
    return toView(row);
  });
}

/**
 * Disconnects the mailbox, repeatably: the connection and its password are deleted, so the watcher stops reading it.
 *
 * Side effects: deletes the `inbox_mailbox` row, audits `inbox.disconnect`, and publishes an `inbox` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @throws ForbiddenError for anyone but an admin.
 */
export async function disconnectInbox(db: Db, principal: Principal): Promise<void> {
  authorize(principal, "settings.manage");
  await db.$transaction(async (tx) => {
    const row = await tx.inboxMailbox.findUnique({
      where: { singleton: true },
      select: { id: true },
    });
    if (row === null) return;
    await tx.inboxMailbox.delete({ where: { id: row.id } });
    await recordAudit(tx, {
      principal,
      action: "inbox.disconnect",
      entity: "inbox_mailbox",
      entityId: row.id,
    });
    await publishChange(tx, ["inbox"], [row.id]);
  });
}
