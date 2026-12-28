// offline-window.test.ts: a view's range taken from a display's offline window: only a range the window holds whole,
// with every occurrence that overlaps it, and all-day events cut at the household's midnight, not UTC's.

// Each day makes a new window: the latest answer holding the range wins, and the older ones go (#1341).

import { QueryClient } from "@tanstack/react-query";
import { Temporal, type Occurrence } from "@app/shared";
import { describe, expect, it } from "vitest";
import { dropOtherWindows, fromWindow, windowKey } from "./offline-window";

const ZONE = "America/New_York";
const at = (date: string) => Temporal.PlainDate.from(date).toZonedDateTime(ZONE).toInstant();

const timed = (title: string, start: string, end: string) =>
  ({
    title,
    when: {
      allDay: false,
      start: Temporal.Instant.from(start),
      end: Temporal.Instant.from(end),
      tzid: ZONE,
    },
  }) as Occurrence;
const allDay = (title: string, startDate: string, endDate: string) =>
  ({
    title,
    when: {
      allDay: true,
      startDate: Temporal.PlainDate.from(startDate),
      endDate: Temporal.PlainDate.from(endDate),
    },
  }) as Occurrence;

/**
 * A client holding a window from 1 to 31 March in New York.
 *
 * @param occurrences - What the window holds.
 * @returns The client.
 */
function withWindow(occurrences: Occurrence[]) {
  const client = new QueryClient();
  client.setQueryData(
    windowKey(at("2032-03-01").toString(), at("2032-04-01").toString(), ZONE),
    occurrences,
  );
  return client;
}

describe("fromWindow", () => {
  const client = withWindow([
    timed("Monday swim", "2032-03-08T12:00:00Z", "2032-03-08T13:00:00Z"),
    // 9 pm on Sunday 14 March in New York is already Monday in UTC.
    timed("Sunday late", "2032-03-15T01:00:00Z", "2032-03-15T02:00:00Z"),
    allDay("Spring break", "2032-03-12", "2032-03-15"),
    allDay("Next week", "2032-03-15", "2032-03-16"),
  ]);
  const week = { start: at("2032-03-08").toString(), end: at("2032-03-15").toString() };

  it("gives a range inside the window the occurrences that overlap it", () => {
    const titles = fromWindow(client, week)?.occurrences.map((occurrence) => occurrence.title);
    expect(titles).toEqual(["Monday swim", "Sunday late", "Spring break"]);
  });

  it("gives nothing for a range the window doesn't hold whole, or without a window", () => {
    expect(
      fromWindow(client, { start: at("2032-03-29").toString(), end: at("2032-04-05").toString() }),
    ).toBe(undefined);
    expect(fromWindow(new QueryClient(), week)).toBe(undefined);
  });
});

describe("fromWindow among several windows", () => {
  // Yesterday's window, fetched first, and today's, a day on; both hold the week of 8 March.
  const yesterday = windowKey(at("2032-03-01").toString(), at("2032-04-01").toString(), ZONE);
  const today = windowKey(at("2032-03-02").toString(), at("2032-04-02").toString(), ZONE);
  const week = { start: at("2032-03-08").toString(), end: at("2032-03-15").toString() };

  /**
   * A client holding yesterday's window, then today's, each answered at its own time.
   *
   * @returns The client.
   */
  function withTwo() {
    const client = new QueryClient();
    client.setQueryData(yesterday, [timed("Old", "2032-03-08T12:00:00Z", "2032-03-08T13:00:00Z")], {
      updatedAt: 1000,
    });
    client.setQueryData(today, [timed("New", "2032-03-08T14:00:00Z", "2032-03-08T15:00:00Z")], {
      updatedAt: 2000,
    });
    return client;
  }

  // The first window with data was taken, the oldest, so a display offline showed events up to a week old (#1341).
  it("DSP-8: takes the latest answer among the windows holding the range", () => {
    const found = fromWindow(withTwo(), week);
    expect(found?.occurrences.map((occurrence) => occurrence.title)).toEqual(["New"]);
    expect(found?.updatedAt).toBe(2000);
  });

  it("DSP-8: takes an older window for a range only it holds", () => {
    const first = { start: at("2032-03-01").toString(), end: at("2032-03-02").toString() };
    expect(fromWindow(withTwo(), first)?.updatedAt).toBe(1000);
  });

  it("DSP-8: dropOtherWindows keeps only the window given", () => {
    const client = withTwo();
    client.setQueryData(["event", "range", "x"], []);
    dropOtherWindows(client, today);
    expect(client.getQueryData(yesterday)).toBe(undefined);
    expect(client.getQueryData(today)).toHaveLength(1);
    expect(client.getQueryData(["event", "range", "x"])).toEqual([]);
  });
});
