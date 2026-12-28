// listener.ts: one dedicated Postgres connection per process that LISTENs for change notices and fans them out to
// subscribers (SSE streams in the web process, jobs in the worker).

// Prisma's pool can't hold a LISTEN, so this is a plain pg client. It reconnects with backoff, and tells subscribers
// when it did, since notices sent while it was away are lost.

import type { ChangeNotice } from "@app/shared";
import pg from "pg";
import type { Logger } from "../logger";
import { createLogger } from "../logger";
import { CHANGE_CHANNEL, decodeChangeNotice } from "./notify";

/** What a subscriber receives. */
export interface ChangeSubscriber {
  /** A notice arrived. */
  readonly onChange: (notice: ChangeNotice) => void;
  /** The connection was lost and is back; anything published in between was missed. */
  readonly onReset: () => void;
}

/** Tuning, mostly for tests. */
export interface ChangeListenerOptions {
  readonly connectionString: string;
  readonly logger?: Logger;
  /** The first reconnect delay; doubles up to {@link ChangeListenerOptions.maxReconnectDelayMs}. */
  readonly reconnectDelayMs?: number;
  readonly maxReconnectDelayMs?: number;
}

/** The LISTEN connection and its subscribers. */
export class ChangeListener {
  readonly #options: Required<ChangeListenerOptions>;
  readonly #subscribers = new Set<ChangeSubscriber>();
  #client: pg.Client | null = null;
  #connecting: Promise<void> | null = null;
  #reconnectTimer: NodeJS.Timeout | null = null;
  #delay: number;
  #stopped = false;
  /** True once a connection has been lost, so the next successful connect is a reset, not the first. */
  #lost = false;

  /**
   * Creates a listener; it connects on the first subscription.
   *
   * @param options - The connection string and tuning.
   */
  constructor(options: ChangeListenerOptions) {
    this.#options = {
      logger: options.logger ?? createLogger("changes"),
      reconnectDelayMs: options.reconnectDelayMs ?? 1000,
      maxReconnectDelayMs: options.maxReconnectDelayMs ?? 30_000,
      connectionString: options.connectionString,
    };
    this.#delay = this.#options.reconnectDelayMs;
  }

  /**
   * Adds a subscriber, connecting if this is the first.
   *
   * @param subscriber - Receives notices and resets.
   * @returns Removes the subscriber. The connection stays up for later subscribers.
   *
   * Side effects: opens the LISTEN connection on first use.
   */
  subscribe(subscriber: ChangeSubscriber): () => void {
    this.#subscribers.add(subscriber);
    void this.start();
    return () => {
      this.#subscribers.delete(subscriber);
    };
  }

  /**
   * Opens the connection and LISTENs, once; later calls return the same promise while connecting.
   *
   * @returns Resolves when LISTEN is active. A failure is logged and schedules a retry instead of rejecting.
   *
   * Side effects: a database connection.
   */
  start(): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    if (this.#client !== null) return Promise.resolve();
    this.#connecting ??= this.#connect().finally(() => {
      this.#connecting = null;
    });
    return this.#connecting;
  }

  /**
   * Closes the connection and stops reconnecting. Subscribers are kept but hear nothing more.
   *
   * @returns Resolves once the connection has ended.
   */
  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#reconnectTimer !== null) clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = null;
    // A connect under way finishes first, and then sees it was stopped and closes its own client (#connect).
    await this.#connecting;
    const client = this.#client;
    this.#client = null;
    if (client !== null) {
      client.removeAllListeners();
      await client.end().catch(() => undefined);
    }
  }

  /**
   * Connects, subscribes to the channel, and wires the loss handlers.
   *
   * @returns Resolves when LISTEN is active.
   */
  async #connect(): Promise<void> {
    const client = new pg.Client({ connectionString: this.#options.connectionString });
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANGE_CHANNEL}`);
    } catch (error) {
      this.#options.logger.warn({ err: error }, "Change listener failed to connect; retrying");
      await client.end().catch(() => undefined);
      this.#scheduleReconnect();
      return;
    }
    // Stopped while connecting: keeping the client would hold the connection open, and the process with it.
    if (this.#stopped) {
      await client.end().catch(() => undefined);
      return;
    }
    this.#client = client;
    this.#delay = this.#options.reconnectDelayMs;
    client.on("notification", (message) => {
      if (message.channel !== CHANGE_CHANNEL || message.payload === undefined) return;
      const notice = decodeChangeNotice(message.payload);
      if (notice === null) return;
      for (const subscriber of this.#subscribers) subscriber.onChange(notice);
    });
    // `error` fires when the server drops the connection; `end` when it closes for any reason. One handler, once.
    const lost = (error?: Error) => {
      if (this.#client !== client) return;
      this.#client = null;
      client.removeAllListeners();
      client.end().catch(() => undefined);
      this.#options.logger.warn(
        { err: error },
        "Change listener lost its connection; reconnecting",
      );
      this.#lost = true;
      this.#scheduleReconnect();
    };
    client.on("error", lost);
    client.on("end", () => {
      lost();
    });
    if (this.#lost) {
      this.#lost = false;
      this.#options.logger.info("Change listener reconnected");
      for (const subscriber of this.#subscribers) subscriber.onReset();
    }
  }

  /**
   * Retries the connection after the current delay, which doubles each time up to the maximum. The backoff spares a
   * database that is restarting from a storm of attempts, and a successful connection resets it.
   */
  #scheduleReconnect(): void {
    if (this.#stopped || this.#reconnectTimer !== null) return;
    const delay = this.#delay;
    this.#delay = Math.min(this.#delay * 2, this.#options.maxReconnectDelayMs);
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      void this.start();
    }, delay);
    this.#reconnectTimer.unref();
  }
}

let shared: ChangeListener | undefined;

/**
 * The process-wide listener, created from `DATABASE_URL` on first use.
 *
 * @returns The shared listener.
 * @throws Error if `DATABASE_URL` is not set.
 */
export function getChangeListener(): ChangeListener {
  if (shared === undefined) {
    const url = process.env.DATABASE_URL;
    if (url === undefined || url === "") {
      throw new Error("DATABASE_URL is not set; see .env.example.");
    }
    shared = new ChangeListener({ connectionString: url });
  }
  return shared;
}
