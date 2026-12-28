// chore-rows.test.ts: where a list's chores show as they're done and undone: a chore that changes part stays in its old
// part until it settles, then takes its place, and a chore new to the list goes straight where it belongs (#2045).

import { Temporal, type ChoreOccurrenceView } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  choreRowKey,
  nextParts,
  rememberParts,
  settleParts,
  shownOrder,
  unsettledKeys,
} from "./chore-rows";

const BED = "0190f3a0-0000-7000-8000-0000000000c1";
const BINS = "0190f3a0-0000-7000-8000-0000000000c2";
const DISHES = "0190f3a0-0000-7000-8000-0000000000c3";
const CATS = "0190f3a0-0000-7000-8000-0000000000c4";
const TODAY = "2031-03-12";
const MAYA = "0190f3a0-0000-7000-8000-00000000000a";

/**
 * One of today's chores.
 *
 * @param choreId - Its chore.
 * @param done - Whether it's done.
 * @returns The occurrence.
 */
function chore(choreId: string, done = false): ChoreOccurrenceView {
  return {
    choreId,
    key: TODAY,
    title: "Chore",
    emoji: null,
    date: Temporal.PlainDate.from(TODAY),
    time: null,
    points: 2,
    requiresApproval: false,
    overdue: false,
    completion: done
      ? {
          memberId: MAYA,
          status: "done",
          completedAt: Temporal.Instant.from(`${TODAY}T07:42:00Z`),
        }
      : null,
  };
}

/**
 * The list's order as keys, with "|" where the done chores start.
 *
 * @param entries - The order `shownOrder` gives.
 * @returns The chores' ids and the marker.
 */
function order(entries: ReturnType<typeof shownOrder>): string[] {
  return entries.map((entry) => (entry === "done" ? "|" : entry.choreId));
}

describe("useChoreRows' parts", () => {
  it("THM-2: shows a list first seen with its open chores, then its done ones, in the day's order", () => {
    const list = [chore(BED, true), chore(BINS), chore(DISHES)];
    expect(order(shownOrder(rememberParts(list), list))).toEqual([BINS, DISHES, "|", BED]);
  });

  it("THM-2: keeps a chore just done among the open ones, where it was, until it settles", () => {
    // The bug in #2045: on Home's card the chore collapsed out of the open ones and grew back among the done ones.
    const before = [chore(BED), chore(BINS), chore(DISHES, true)];
    const after = [chore(BED, true), chore(BINS), chore(DISHES, true)];
    const parts = nextParts(rememberParts(before), after);
    expect(order(shownOrder(parts, after))).toEqual([BED, BINS, "|", DISHES]);
    expect(unsettledKeys(parts)).toEqual([choreRowKey(after[0] ?? chore(BED))]);
    const settled = settleParts(parts, new Set(unsettledKeys(parts)));
    expect(order(shownOrder(settled, after))).toEqual([BINS, "|", BED, DISHES]);
    expect(unsettledKeys(settled)).toEqual([]);
  });

  it("THM-2: keeps a chore just undone among the done ones until it settles, then brings it back up", () => {
    const before = [chore(BED, true), chore(BINS)];
    const after = [chore(BED), chore(BINS)];
    const parts = nextParts(rememberParts(before), after);
    expect(order(shownOrder(parts, after))).toEqual([BINS, "|", BED]);
    const settled = settleParts(parts, new Set(unsettledKeys(parts)));
    expect(order(shownOrder(settled, after))).toEqual([BED, BINS, "|"]);
  });

  it("THM-2: leaves a chore done and undone again before it settled where it was, with nothing to settle", () => {
    const open = [chore(BED), chore(BINS)];
    const done = nextParts(rememberParts(open), [chore(BED, true), chore(BINS)]);
    const undone = nextParts(done, open);
    expect(unsettledKeys(undone)).toEqual([]);
    expect(order(shownOrder(undone, open))).toEqual([BED, BINS, "|"]);
  });

  it("THM-2: puts a chore new to the list where it belongs at once, as anyone's chore done by its member", () => {
    const before = [chore(BED)];
    const after = [chore(BED), chore(CATS, true)];
    const parts = nextParts(rememberParts(before), after);
    expect(unsettledKeys(parts)).toEqual([]);
    expect(order(shownOrder(parts, after))).toEqual([BED, "|", CATS]);
  });

  it("THM-2: forgets a chore gone from the list, so one coming back goes where it belongs", () => {
    const first = rememberParts([chore(BED), chore(CATS)]);
    const gone = nextParts(first, [chore(BED)]);
    expect(gone.shown.has(choreRowKey(chore(CATS)))).toBe(false);
    const back = nextParts(gone, [chore(BED), chore(CATS, true)]);
    expect(order(shownOrder(back, [chore(BED), chore(CATS, true)]))).toEqual([BED, "|", CATS]);
  });

  it("THM-2: settles only the chores named, so one done later waits its own turn", () => {
    const start = rememberParts([chore(BED), chore(BINS)]);
    const both = [chore(BED, true), chore(BINS, true)];
    const parts = nextParts(start, both);
    const settled = settleParts(parts, new Set([choreRowKey(chore(BED))]));
    expect(order(shownOrder(settled, both))).toEqual([BINS, "|", BED]);
    expect(unsettledKeys(settled)).toEqual([choreRowKey(chore(BINS))]);
  });

  it("THM-2: has no start of the done ones in an empty list, so its first chores are its data arriving", () => {
    expect(shownOrder(rememberParts([]), [])).toEqual([]);
  });
});
