// session.ts: the inbox watcher's long-lived IMAP session on imapflow: the folder open read only, the messages past a
// UID listed and downloaded one at a time, and a wait for new mail, through IDLE where the server offers it.

// imapflow allows no other command while a fetch is being read, so a check lists UIDs and sizes first and downloads
// each message afterwards. A manual IDLE lasts until the next command, which is how a wait ends: the check's own NOOP.

// imapflow watches the socket too: after `socketTimeout` with nothing heard it ends an IDLE with a NOOP to see whether
// the server is still there, and with auto-IDLE off nothing idles again, so the next quiet spell closes the connection.
// Its default is 5 minutes, and a quiet server (one that sends nothing while idling) would drop every few minutes,
// well inside the watcher's 29-minute IDLE. So the session's timeout is longer than any IDLE, and an IDLE that ends on
// its own while the wait goes on is entered again.

import "server-only";
import { ImapFlow, type ImapFlowOptions } from "imapflow";
import { UnavailableError } from "../../errors";
import { imapConnectOptions, imapErrorCode, type MailboxSettings } from "./client";

/** A message waiting past the last UID read. */
export interface WaitingMessage {
  readonly uid: bigint;
  /** Its size in bytes, as the server reports it, so a huge one is never downloaded. */
  readonly size: number;
}

/** One connection to the mailbox, with its folder open. */
export interface MailSession {
  /** The folder's UIDVALIDITY now: while it stays the same, its UIDs name the same messages. */
  readonly uidValidity: () => bigint;
  /** The UID the next message will get. */
  readonly uidNext: () => number;
  /** Whether the server offers IDLE (RFC 2177). */
  readonly idle: boolean;
  /** The messages past a UID, in UID order. */
  readonly listAfter: (uid: bigint) => Promise<WaitingMessage[]>;
  /** A message's source, or null when it has gone since it was listed. */
  readonly download: (uid: bigint) => Promise<Buffer | null>;
  /**
   * Waits for new mail: until the server announces some while idling, the time is up, or the signal aborts. Rejects
   * when the connection drops.
   */
  readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Logs out, or closes the socket if that fails. */
  readonly close: () => Promise<void>;
}

/** Opens a session; `openMailbox`, or a fake in tests. */
export type OpenMailbox = (settings: MailboxSettings) => Promise<MailSession>;

/**
 * How long the session's socket may stay quiet before imapflow probes it: longer than the watcher's IDLE (29 minutes,
 * `IDLE_MS` in inbox/watcher.ts), whose re-entry is the session's own traffic. A dead server is then found up to half
 * an hour late, or at once by the NOOP that follows each IDLE.
 */
export const SESSION_SOCKET_TIMEOUT_MS = 31 * 60_000;

/**
 * How long an IDLE must have lasted for the wait to enter it again when it ends on its own: one that ends at once
 * (refused, or failed) isn't retried, so a server that won't idle isn't asked over and over until the wait's time is up.
 */
const MIN_IDLE_MS = 60_000;

/**
 * Connects, logs in, and opens the folder read only (EXAMINE), so nothing in it is marked as read.
 *
 * Network calls: an IMAP connection to the server, after its address is checked on a hosted instance, kept open until
 * `close`.
 *
 * @param settings - The mailbox.
 * @param connect - Makes the imapflow client from its options; a fake in tests.
 * @returns The session.
 * @throws UnavailableError with an `INBOX_ERROR_CODES` code when the address is refused (`imapConnectOptions`), or
 *   connecting, logging in, or opening the folder fails.
 */
export async function openMailbox(
  settings: MailboxSettings,
  connect: (options: ImapFlowOptions) => ImapFlow = (options) => new ImapFlow(options),
): Promise<MailSession> {
  const client = connect({
    ...(await imapConnectOptions(settings)),
    socketTimeout: SESSION_SOCKET_TIMEOUT_MS,
  });
  // A failure on the socket also comes as an "error" event, and without a listener it would crash the worker; the
  // "close" that follows is what ends the session.
  client.on("error", () => undefined);
  let closed = false;
  client.on("close", () => {
    closed = true;
  });
  try {
    await client.connect();
  } catch (error) {
    throw new UnavailableError("Lantern couldn't log in to the mailbox.", imapErrorCode(error));
  }
  try {
    await client.mailboxOpen(settings.folder, { readOnly: true });
  } catch (error) {
    await client.logout().catch(() => undefined);
    throw new UnavailableError(
      `Lantern couldn't open the folder ${settings.folder}.`,
      imapErrorCode(error, "folder"),
    );
  }
  const dropped = () =>
    new UnavailableError("The connection to the mailbox dropped.", "inbox_unreachable");
  const mailbox = () => {
    if (closed || client.mailbox === false) throw dropped();
    return client.mailbox;
  };
  return {
    uidValidity: () => mailbox().uidValidity,
    uidNext: () => mailbox().uidNext,
    idle: client.capabilities.has("IDLE"),
    async listAfter(uid) {
      try {
        // NOOP ends a manual IDLE and, without IDLE, has the server report what arrived since the last command.
        await client.noop();
        if (mailbox().exists === 0) return [];
        // `n:*` always includes the newest message, even when its UID is below n, so the list is filtered again.
        const found = await client.fetchAll(
          `${String(uid + 1n)}:*`,
          { uid: true, size: true },
          { uid: true },
        );
        return found
          .map((message) => ({ uid: BigInt(message.uid), size: message.size ?? 0 }))
          .filter((message) => message.uid > uid)
          .sort((a, b) => (a.uid < b.uid ? -1 : 1));
      } catch (error) {
        throw new UnavailableError("Lantern couldn't read the mailbox.", imapErrorCode(error));
      }
    },
    async download(uid) {
      try {
        const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
        return message === false || message === undefined ? null : (message.source ?? null);
      } catch (error) {
        throw new UnavailableError("Lantern couldn't read a message.", imapErrorCode(error));
      }
    },
    wait(ms, signal) {
      return new Promise<void>((resolve, reject) => {
        if (closed) {
          reject(dropped());
          return;
        }
        let finished = false;
        let lastedTimer: ReturnType<typeof setTimeout> | undefined;
        const finish = (failure?: Error) => {
          finished = true;
          clearTimeout(timer);
          clearTimeout(lastedTimer);
          signal.removeEventListener("abort", onAbort);
          client.off("exists", onExists);
          client.off("close", onClose);
          if (failure === undefined) resolve();
          else reject(failure);
        };
        const onAbort = () => {
          finish();
        };
        const onExists = () => {
          finish();
        };
        const onClose = () => {
          finish(dropped());
        };
        const timer = setTimeout(onAbort, ms);
        signal.addEventListener("abort", onAbort);
        client.on("exists", onExists);
        client.on("close", onClose);
        // The IDLE runs until the next command (the check's NOOP); a failed one shows as the connection's close. One
        // that ends before that, as imapflow's probe of a quiet socket ends it, is entered again while the wait goes on.
        const enterIdle = () => {
          let lasted = false;
          lastedTimer = setTimeout(() => {
            lasted = true;
          }, MIN_IDLE_MS);
          void client
            .idle()
            .catch(() => undefined)
            .then(() => {
              clearTimeout(lastedTimer);
              if (lasted && !finished && !closed) enterIdle();
            });
        };
        if (client.capabilities.has("IDLE")) enterIdle();
      });
    },
    async close() {
      if (closed) return;
      await client.logout().catch(() => {
        client.close();
      });
    },
  };
}
