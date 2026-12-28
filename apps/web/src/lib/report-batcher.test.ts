// report-batcher.test.ts: the browser's batches: the size and time thresholds, the keepalive flush as the page goes,
// nothing collected while off, the offline cap, and a failed batch dropped rather than retried.

import { type ClientReport, Temporal } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLUSH_AFTER_MS, FLUSH_AT, HELD_CAP, ReportBatcher } from "./report-batcher";

/**
 * A screen report, numbered by its route's place.
 *
 * @param n - Which one.
 * @returns The report.
 */
const screen = (n: number): ClientReport => ({
  kind: "screen",
  route: n % 2 === 0 ? "/app" : "/app/lists",
  at: Temporal.Instant.fromEpochMilliseconds(n),
  surface: "app",
  browser: "chrome",
  os: "linux",
});

/** What the fake send received. */
let sent: { reports: ClientReport[]; keepalive: boolean }[] = [];
let online = true;
let fail = false;

/**
 * A batcher whose sends are recorded.
 *
 * @returns The batcher, collecting.
 */
function batcher(): ReportBatcher {
  const made = new ReportBatcher({
    send: (reports, keepalive) => {
      sent.push({ reports, keepalive });
      return fail ? Promise.reject(new Error("offline")) : Promise.resolve();
    },
    isOnline: () => online,
  });
  made.setActive(true);
  return made;
}

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  online = true;
  fail = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ReportBatcher", () => {
  it("TEL-3: sends a batch once 20 reports wait", () => {
    const reports = batcher();
    for (let n = 0; n < FLUSH_AT - 1; n += 1) reports.add(screen(n));
    expect(sent).toHaveLength(0);
    reports.add(screen(FLUSH_AT));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.reports).toHaveLength(FLUSH_AT);
    expect(sent[0]?.keepalive).toBe(false);
  });

  it("TEL-3: sends what waits 30 seconds after the first report", () => {
    const reports = batcher();
    reports.add(screen(1));
    vi.advanceTimersByTime(FLUSH_AFTER_MS - 1);
    expect(sent).toHaveLength(0);
    reports.add(screen(2));
    vi.advanceTimersByTime(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.reports).toHaveLength(2);
  });

  it("TEL-3: flushes with keepalive as the page goes, in batches of at most 50", async () => {
    const reports = batcher();
    online = false;
    for (let n = 0; n < 60; n += 1) reports.add(screen(n));
    online = true;
    await reports.flush(true);
    expect(sent.map((batch) => batch.reports.length)).toEqual([50, 10]);
    expect(sent.every((batch) => batch.keepalive)).toBe(true);
    expect(reports.waiting).toBe(0);
  });

  it("TEL-1: collects nothing while off, and turning off drops what waits", async () => {
    const reports = batcher();
    reports.add(screen(1));
    reports.setActive(false);
    expect(reports.waiting).toBe(0);
    reports.add(screen(2));
    await reports.flush(true);
    vi.advanceTimersByTime(FLUSH_AFTER_MS);
    expect(sent).toHaveLength(0);
  });

  it("TEL-3: holds at most 100 offline, the oldest dropped, and sends them once back online", async () => {
    const reports = batcher();
    online = false;
    for (let n = 0; n < HELD_CAP + 30; n += 1) reports.add(screen(n));
    expect(sent).toHaveLength(0);
    expect(reports.waiting).toBe(HELD_CAP);
    online = true;
    await reports.flush();
    const first = sent[0]?.reports[0];
    expect(first?.at.epochMilliseconds).toBe(30);
    expect(sent.flatMap((batch) => batch.reports)).toHaveLength(HELD_CAP);
  });

  it("TEL-3: drops a batch that fails, never sending it again", async () => {
    const reports = batcher();
    fail = true;
    reports.add(screen(1));
    await reports.flush();
    fail = false;
    await reports.flush();
    vi.advanceTimersByTime(FLUSH_AFTER_MS);
    expect(sent).toHaveLength(1);
    expect(reports.waiting).toBe(0);
  });
});
