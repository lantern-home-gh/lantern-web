// report-batcher.ts: gathers the browser's usage and error reports and sends them to its own server in batches: at 20
// reports, 30 seconds after the first waiting one, or at once as the page is hidden or left.

// TEL-3 (#1874, SPEC Section 6.21; docs/decisions/1874-client-reports.md). Inactive (the household sends nothing, or
// the demo) it collects nothing at all, and turning inactive drops what waits. Offline it holds at most 100 reports,
// the oldest dropped, until the browser is back online; a batch the server refuses or that fails to arrive is dropped,
// never retried, so a report can't pile up or loop.
import { MAX_REPORT_BATCH, type ClientReport } from "@app/shared";

/** How many waiting reports send a batch at once. */
export const FLUSH_AT = 20;

/** How long the first waiting report waits for others before a batch goes. */
export const FLUSH_AFTER_MS = 30_000;

/** The most reports held while they can't be sent; past it the oldest go. */
export const HELD_CAP = 100;

/** What the batcher needs from the page. */
export interface BatcherOptions {
  /** Sends one batch; `keepalive` when the page is going away. */
  readonly send: (reports: ClientReport[], keepalive: boolean) => Promise<unknown>;
  /** Whether the browser is online; always, unless told otherwise. */
  readonly isOnline?: () => boolean;
}

/** Batches reports for the page's own server. */
export class ReportBatcher {
  private queue: ClientReport[] = [];

  private active = false;

  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * A batcher, inactive until {@link setActive} says otherwise.
   *
   * @param options - How it sends, and how it tells it's online.
   */
  constructor(private readonly options: BatcherOptions) {}

  /**
   * Whether reports are being collected.
   *
   * @returns True while collecting.
   */
  get collecting(): boolean {
    return this.active;
  }

  /**
   * How many reports wait.
   *
   * @returns The count.
   */
  get waiting(): number {
    return this.queue.length;
  }

  /**
   * Starts or stops collecting; stopping drops whatever waits.
   *
   * @param active - Whether the household sends reports now, outside the demo.
   */
  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.queue = [];
      this.clearTimer();
    }
  }

  /**
   * Adds a report while collecting, sending a batch once 20 wait, or starting the 30-second wait for the first.
   *
   * @param report - The report.
   * Side effects: may send a batch.
   */
  add(report: ClientReport): void {
    if (!this.active) return;
    this.queue.push(report);
    if (this.queue.length > HELD_CAP) this.queue.splice(0, this.queue.length - HELD_CAP);
    if (this.queue.length >= FLUSH_AT) this.later(0);
    else if (this.timer === null) this.later(FLUSH_AFTER_MS);
  }

  /**
   * Sends everything waiting, in batches of at most 50, unless offline, when it holds them for later.
   *
   * @param keepalive - True as the page is hidden or left: each batch goes with `keepalive`, without waiting for the
   *   one before, so it outlives the page.
   * @returns Resolves once the batches have been sent or dropped.
   * Side effects: network requests through `send`.
   */
  async flush(keepalive = false): Promise<void> {
    this.clearTimer();
    if (!this.active || this.queue.length === 0) return;
    if (this.options.isOnline?.() === false) {
      // Held for when the browser is back online, which flushes again; until then the timer tries again.
      this.later(FLUSH_AFTER_MS);
      return;
    }
    const batches: ClientReport[][] = [];
    while (this.queue.length > 0) batches.push(this.queue.splice(0, MAX_REPORT_BATCH));
    for (const batch of batches) {
      const sent = this.options.send(batch, keepalive).catch(() => undefined);
      if (!keepalive) await sent;
    }
  }

  /**
   * Sends what waits after a while, or at once for none; `flush` never rejects, since each batch's failure is dropped.
   *
   * @param ms - How long to wait first.
   */
  private later(ms: number): void {
    if (ms === 0) {
      this.flush().catch(() => undefined);
      return;
    }
    this.timer = setTimeout(() => {
      this.flush().catch(() => undefined);
    }, ms);
  }

  /** Stops the wait for a batch. */
  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
