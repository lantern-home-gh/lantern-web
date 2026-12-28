// session.test.ts: the session's wait for new mail on a quiet server, against a fake imapflow client that probes a
// quiet socket and closes it as imapflow 2.5 does, with fake timers. The real server is in session.int.test.ts.

import { EventEmitter } from "node:events";
import type { ImapFlow, ImapFlowOptions } from "imapflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS } from "../../inbox/watcher";
import type { MailboxSettings } from "./client";
import { openMailbox, type MailSession } from "./session";

const MAILBOX: MailboxSettings = {
  host: "imap.example.com",
  port: 993,
  security: "tls",
  username: "family@example.com",
  password: "app-password",
  folder: "INBOX",
};

/** imapflow's socket timeout when none is given. */
const DEFAULT_SOCKET_TIMEOUT_MS = 5 * 60_000;

/**
 * An imapflow client on a server that sends nothing while idling. As imapflow does, after its socket timeout with
 * nothing heard it ends an IDLE with a NOOP (whose answer is traffic), and when not idling it closes the connection.
 */
class QuietImap extends EventEmitter {
  readonly capabilities = new Map<string, boolean>([["IDLE", true]]);
  readonly mailbox = { uidValidity: 7n, uidNext: 1, exists: 0 };
  readonly socketTimeout: number;
  idles = 0;
  closed = false;
  #endIdle: (() => void) | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Makes the fake from the options the session passes imapflow.
   *
   * @param options - The session's options.
   * @param socketTimeout - Overrides the options' timeout, to test the IDLE's re-entry on its own.
   */
  constructor(
    readonly options: ImapFlowOptions,
    socketTimeout?: number,
  ) {
    super();
    this.socketTimeout = socketTimeout ?? options.socketTimeout ?? DEFAULT_SOCKET_TIMEOUT_MS;
  }

  connect(): Promise<void> {
    this.#heard();
    return Promise.resolve();
  }

  mailboxOpen(): Promise<unknown> {
    this.#heard();
    return Promise.resolve(this.mailbox);
  }

  idle(): Promise<boolean> {
    if (this.#endIdle !== null) return Promise.resolve(true);
    this.idles += 1;
    this.#heard();
    return new Promise((resolve) => {
      this.#endIdle = () => {
        this.#endIdle = null;
        resolve(true);
      };
    });
  }

  noop(): Promise<void> {
    this.#endIdle?.();
    this.#heard();
    return Promise.resolve();
  }

  logout(): Promise<void> {
    this.close();
    return Promise.resolve();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.#timer);
    this.#endIdle?.();
    this.emit("close");
  }

  #heard(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (this.#endIdle === null) {
        this.close();
        return;
      }
      // The probe: the NOOP breaks the IDLE, and the server's answer to it is traffic.
      this.#endIdle();
      this.#heard();
    }, this.socketTimeout);
  }
}

/**
 * Opens a session on a quiet fake.
 *
 * @param socketTimeout - The fake's timeout, in place of the session's own.
 * @returns The session and its fake client.
 */
async function quietSession(
  socketTimeout?: number,
): Promise<{ session: MailSession; client: QuietImap }> {
  let client: QuietImap | undefined;
  const session = await openMailbox(MAILBOX, (options) => {
    client = new QuietImap(options, socketTimeout);
    return client as unknown as ImapFlow;
  });
  if (client === undefined) throw new Error("No client was made.");
  return { session, client };
}

/**
 * Starts a wait and notes when it settles.
 *
 * @param session - The session.
 * @returns Whether it has resolved, or the error it rejected with, so far.
 */
function startWait(session: MailSession): { resolved: boolean; failure: unknown } {
  const state: { resolved: boolean; failure: unknown } = { resolved: false, failure: undefined };
  session.wait(IDLE_MS, new AbortController().signal).then(
    () => {
      state.resolved = true;
    },
    (error: unknown) => {
      state.failure = error;
    },
  );
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("openMailbox's wait", () => {
  it("EML-1: gives the session a socket timeout longer than the watcher's IDLE", async () => {
    const { client } = await quietSession();
    expect(client.options.socketTimeout).toBeGreaterThan(IDLE_MS);
  });

  // With imapflow's 5-minute default, a server that sends nothing while idling dropped every 10 minutes or so.
  it("EML-1: a quiet IDLE stays open for longer than 5 minutes, until the wait's time is up", async () => {
    const { session, client } = await quietSession();
    const wait = startWait(session);
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    expect(client.closed).toBe(false);
    expect(wait).toEqual({ resolved: false, failure: undefined });
    await vi.advanceTimersByTimeAsync(IDLE_MS - 11 * 60_000);
    expect(wait).toEqual({ resolved: true, failure: undefined });
    expect(client.closed).toBe(false);
  });

  // The second line of defence: an IDLE imapflow ends itself is entered again, so its next probe finds one running.
  it("EML-1: enters an IDLE again when imapflow's probe of a quiet socket ends it", async () => {
    const { session, client } = await quietSession(DEFAULT_SOCKET_TIMEOUT_MS);
    const wait = startWait(session);
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    expect(client.closed).toBe(false);
    expect(client.idles).toBeGreaterThanOrEqual(4);
    expect(wait).toEqual({ resolved: false, failure: undefined });
  });

  it("EML-1: doesn't enter an IDLE again once the wait is over", async () => {
    const { session, client } = await quietSession();
    const controller = new AbortController();
    const waited = session.wait(IDLE_MS, controller.signal);
    // Long enough that the IDLE would count as lasting, were the wait still on.
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    controller.abort();
    await waited;
    // The check's NOOP ends the IDLE the wait left running.
    await session.listAfter(0n);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(client.idles).toBe(1);
  });

  it("EML-1: rejects the wait when the connection drops", async () => {
    const { session, client } = await quietSession();
    const wait = startWait(session);
    client.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.failure).toMatchObject({ code: "inbox_unreachable" });
  });
});
