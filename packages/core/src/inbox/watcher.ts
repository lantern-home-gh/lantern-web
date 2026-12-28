// watcher.ts: the inbox watcher, a long-lived loop in the worker that keeps one IMAP session to the household's
// mailbox and processes each new message as it arrives.

// It isn't a pg-boss job, just as the change listener isn't: it holds a connection open. Where the server offers IDLE
// it waits for the server to announce mail (re-entering IDLE every 29 minutes, as RFC 2177 asks); otherwise it checks
// every 2 minutes. Each check reads the messages past the last UID seen, in UID order, and saves the UID after each,
// so a crash part way reads none of them twice; processMessage also skips a Message-ID already logged. A changed
// UIDVALIDITY means the folder's UIDs name other messages now, so the watcher starts again from the newest rather than
// reading the folder again. Failures back off from a minute, doubling up to an hour, and show in the connection's
// status; an inbox notice that changes the mailbox's settings makes it reconnect at once.

import { nowInstant } from "@app/shared";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey } from "../crypto";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { UnavailableError } from "../errors";
import type { MailboxSettings } from "../integrations/imap/client";
import { openMailbox, type MailSession, type OpenMailbox } from "../integrations/imap/session";
import type { Logger } from "../logger";
import {
  logOversizedMessage,
  MAX_MESSAGE_BYTES,
  processMessage,
  type ProcessDependencies,
} from "./process";

/** How often a server without IDLE is checked. */
export const POLL_MS = 2 * 60_000;
/** How long one IDLE lasts before it is re-entered; servers may drop one idle for 30 minutes. */
export const IDLE_MS = 29 * 60_000;
/** The first wait after a failure; it doubles with each failure in a row. */
const FIRST_BACKOFF_MS = 60_000;
/** The longest wait after failures. */
const MAX_BACKOFF_MS = 60 * 60_000;

/**
 * How long to wait after failures in a row: a minute, doubling, up to an hour.
 *
 * @param failures - The failures in a row, one or more.
 * @returns The wait in milliseconds.
 */
export function backoffMs(failures: number): number {
  return Math.min(FIRST_BACKOFF_MS * 2 ** Math.max(0, failures - 1), MAX_BACKOFF_MS);
}

/** What the watcher depends on; tests replace them. */
export interface WatcherDependencies extends ProcessDependencies {
  /** Opens a session; imapflow's by default. */
  readonly openMailbox?: OpenMailbox;
  /** APP_SECRET_KEY, which the password's encryption comes from; the environment's by default. */
  readonly secret?: string;
  /** Turns the waits down for tests. */
  readonly backoffMs?: (failures: number) => number;
  readonly pollMs?: number;
}

/** The mailbox row as the watcher reads it. */
type MailboxRow = NonNullable<Awaited<ReturnType<Db["inboxMailbox"]["findUnique"]>>>;

/**
 * What a connection depends on: a change to any of these needs a new session. The extra senders don't, as each
 * message reads them, nor does where the watcher has read to, which it writes itself.
 *
 * @param row - The mailbox, or null for none.
 * @returns A key that differs when the session must be replaced.
 */
function settingsKey(row: MailboxRow | null): string | null {
  if (row === null) return null;
  return JSON.stringify([
    row.host,
    row.port,
    row.security,
    row.username,
    row.passwordEncrypted,
    row.folder,
  ]);
}

/**
 * Reads the folder's messages past the last UID read, in UID order, processing each and saving its UID after it.
 *
 * Side effects: `inbox_message` rows and what their invites and imports write (processMessage), and the mailbox's
 * `last_uid`, or `uid_validity` and `last_uid` when the folder's UIDVALIDITY changed.
 *
 * @param db - The database client.
 * @param session - The open session.
 * @param deps - processMessage's dependencies.
 * @returns How many messages were read.
 * @throws UnavailableError when the server fails part way; what was read before stays read.
 */
export async function checkMailboxOnce(
  db: Db,
  session: MailSession,
  deps: ProcessDependencies = {},
): Promise<number> {
  const row = await db.inboxMailbox.findUnique({ where: { singleton: true } });
  if (row === null) return 0;
  const uidValidity = session.uidValidity();
  if (uidValidity !== row.uidValidity) {
    // The folder was recreated, or the server renumbered it: its old UIDs mean nothing, and reading it all again would
    // import its history, so the watcher starts again from the newest message, as connecting does.
    await db.inboxMailbox.update({
      where: { id: row.id },
      data: { uidValidity, lastUid: BigInt(Math.max(0, session.uidNext() - 1)) },
    });
    return 0;
  }
  let read = 0;
  for (const message of await session.listAfter(row.lastUid)) {
    const source = { uidValidity, uid: message.uid };
    if (message.size > MAX_MESSAGE_BYTES) {
      await logOversizedMessage(db, source);
    } else {
      const raw = await session.download(message.uid);
      if (raw !== null) await processMessage(db, raw, source, deps);
    }
    // Only forward, and only while the mailbox is still the one being read: a reconnect to another folder resets it.
    await db.inboxMailbox.updateMany({
      where: { id: row.id, uidValidity, lastUid: { lt: message.uid } },
      data: { lastUid: message.uid },
    });
    read += 1;
  }
  return read;
}

/** The watcher: start it once, poke it on inbox notices, and stop it when the worker stops. */
export class InboxWatcher {
  readonly #db: Db;
  readonly #logger: Logger;
  readonly #deps: WatcherDependencies;
  #running: Promise<void> | null = null;
  #stopped = false;
  /** The settings the current session (or backoff) is for. */
  #key: string | null = null;
  /** Ends the current wait: a backoff, a poll, or an IDLE. */
  #interrupt = new AbortController();

  /**
   * Makes a watcher, not yet started.
   *
   * @param db - The database client.
   * @param logger - The worker's logger.
   * @param deps - The session, the secret, and the waits, for tests.
   */
  constructor(db: Db, logger: Logger, deps: WatcherDependencies = {}) {
    this.#db = db;
    this.#logger = logger;
    this.#deps = deps;
  }

  /** Starts the loop, once; it runs until {@link InboxWatcher.stop}. */
  start(): void {
    this.#running ??= this.#loop();
  }

  /**
   * Tells the watcher the mailbox may have changed, on an inbox notice or after missed ones: it reconnects at once
   * when the settings did change, and otherwise carries on, so its own status notices don't cut a backoff short.
   */
  async poke(): Promise<void> {
    try {
      const row = await this.#db.inboxMailbox.findUnique({ where: { singleton: true } });
      if (settingsKey(row) !== this.#key) this.#interrupt.abort();
    } catch {
      // Unsure whether anything changed: reconnecting is always safe.
      this.#interrupt.abort();
    }
  }

  /** Stops the loop and closes the session, waiting for a message being read to finish. */
  async stop(): Promise<void> {
    this.#stopped = true;
    this.#interrupt.abort();
    await this.#running;
  }

  async #loop(): Promise<void> {
    while (!this.#stopped) {
      this.#interrupt = new AbortController();
      const row = await this.#db.inboxMailbox
        .findUnique({ where: { singleton: true } })
        .catch((error: unknown) => {
          this.#logger.error({ err: error }, "The inbox watcher couldn't read the mailbox");
          return undefined;
        });
      if (row === undefined) {
        await pause(FIRST_BACKOFF_MS, this.#interrupt.signal);
        continue;
      }
      this.#key = settingsKey(row);
      if (row === null) {
        // No mailbox: nothing to do until an admin connects one, which pokes the watcher.
        await pause(Number.MAX_SAFE_INTEGER, this.#interrupt.signal);
        continue;
      }
      await this.#session(row);
    }
  }

  /**
   * Runs one session to the mailbox until it fails, the settings change, or the watcher stops.
   *
   * @param row - The mailbox.
   */
  async #session(row: MailboxRow): Promise<void> {
    let session: MailSession | null = null;
    try {
      session = await (this.#deps.openMailbox ?? openMailbox)(this.#settingsOf(row));
      const waitMs = session.idle ? IDLE_MS : (this.#deps.pollMs ?? POLL_MS);
      await this.#check(session);
      while (!this.#ending()) {
        await session.wait(waitMs, this.#interrupt.signal);
        // Woken by a stop or new settings rather than by mail: the loop above makes the new session.
        if (this.#ending()) break;
        await this.#check(session);
      }
    } catch (error) {
      const failures = await this.#recordFailure(row, error);
      await pause((this.#deps.backoffMs ?? backoffMs)(failures), this.#interrupt.signal);
    } finally {
      await session?.close().catch(() => undefined);
    }
  }

  /**
   * Whether the session should end: the watcher is stopping, or was poked with new settings. A method, since both
   * change while a wait is under way, which TypeScript's narrowing can't see.
   *
   * @returns Whether to end it.
   */
  #ending(): boolean {
    return this.#stopped || this.#interrupt.signal.aborted;
  }

  /**
   * One check, then the connection's status: healthy, with a notice only when it was failing before, so a quiet
   * mailbox doesn't refresh the settings screen every two minutes.
   *
   * @param session - The open session.
   */
  async #check(session: MailSession): Promise<void> {
    const read = await checkMailboxOnce(this.#db, session, this.#deps);
    if (read > 0) this.#logger.info({ read }, "Inbox messages read");
    await this.#db.$transaction(async (tx) => {
      const healed = await tx.inboxMailbox.updateMany({
        where: { singleton: true, OR: [{ failures: { gt: 0 } }, { errorCode: { not: null } }] },
        data: { failures: 0, errorCode: null, lastCheckedAt: fromInstant(nowInstant()) },
      });
      if (healed.count > 0) {
        await publishChange(tx, ["inbox"], []);
        return;
      }
      await tx.inboxMailbox.updateMany({
        where: { singleton: true },
        data: { lastCheckedAt: fromInstant(nowInstant()) },
      });
    });
  }

  /**
   * Counts a failure and records its code, with a notice when the code changes, so the settings screen shows it.
   *
   * @param row - The mailbox the session was for.
   * @param error - What failed.
   * @returns The failures in a row, for the backoff.
   */
  async #recordFailure(row: MailboxRow, error: unknown): Promise<number> {
    // The server's failures carry their code; anything else (the database, say) is logged and backed off alike.
    const code =
      error instanceof UnavailableError ? (error.code ?? "inbox_bad_response") : row.errorCode;
    if (!(error instanceof UnavailableError)) {
      this.#logger.error({ err: error }, "The inbox watcher failed");
    }
    try {
      return await this.#db.$transaction(async (tx) => {
        const updated = await tx.inboxMailbox.update({
          where: { id: row.id },
          data: { failures: { increment: 1 }, errorCode: code },
        });
        if (updated.errorCode !== row.errorCode) await publishChange(tx, ["inbox"], []);
        return updated.failures;
      });
    } catch {
      // The mailbox was disconnected meanwhile; the next round finds none.
      return 1;
    }
  }

  /**
   * The session's settings, with the password decrypted.
   *
   * @param row - The mailbox.
   * @returns What imapflow connects with.
   * @throws UnavailableError `inbox_unauthorized` for a password encrypted under another APP_SECRET_KEY, which the
   *   admin then enters again.
   */
  #settingsOf(row: MailboxRow): MailboxSettings {
    const key = deriveKey(this.#deps.secret ?? process.env.APP_SECRET_KEY ?? "", "inbox-password");
    let password: string;
    try {
      password = decryptSecret(key, row.passwordEncrypted);
    } catch {
      throw new UnavailableError(
        "The mailbox's password needs entering again.",
        "inbox_unauthorized",
      );
    }
    return {
      host: row.host,
      port: row.port,
      security: row.security,
      username: row.username,
      password,
      folder: row.folder,
    };
  }
}

/**
 * Waits, or stops waiting when the signal aborts.
 *
 * @param ms - How long.
 * @param signal - Ends the wait early.
 * @returns Resolves either way.
 */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    // setTimeout holds at most about 24.8 days; a longer wait is only ever ended by the signal.
    const timer = setTimeout(done, Math.min(ms, 2 ** 31 - 1));
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
