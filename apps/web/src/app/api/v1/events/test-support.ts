// test-support.ts: shared parts of the events route tests: the members tests' header principal and seeded
// household, plus a calendar with the adult as default member, and a listener that records change notices.

import { ChangeListener, createLogger, getDb, publishChange, uuidv7 } from "@app/core";
import { Temporal, nowInstant, type ChangeNotice } from "@app/shared";
import { seedHousehold, type Seed } from "../members/test-support";

export { PRINCIPAL_HEADER, call, resolvePrincipal } from "../members/test-support";

/** The seeded household plus its calendar and the notices received so far. */
export interface EventSeed extends Seed {
  readonly calendarId: string;
  readonly notices: ChangeNotice[];
  readonly listener: ChangeListener;
}

/**
 * Seeds the household, one visible local calendar whose default member is the adult, and a notice listener.
 *
 * @returns The seed.
 *
 * Side effects: database rows and a LISTEN connection; call `listener.stop()` afterwards.
 */
export async function seedCalendar(): Promise<EventSeed> {
  const seed = await seedHousehold();
  const calendar = await getDb().calendar.create({
    data: {
      name: "Family",
      color: "slate",
      defaultMembers: { create: [{ memberId: seed.ids.adult }] },
    },
  });
  const notices: ChangeNotice[] = [];
  const listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("events-test"),
  });
  listener.subscribe({
    onChange: (notice) => notices.push(notice),
    onReset: () => undefined,
  });
  await listener.start();
  return { ...seed, calendarId: calendar.id, notices, listener };
}

/**
 * Waits for the notices to reach a count, within the two seconds SPEC Section 4.4 allows.
 *
 * @param seed - The seed.
 * @param count - How many notices to expect in all.
 * @returns The latest notice.
 * @throws Error when they don't arrive.
 */
export async function noticeNumber(seed: EventSeed, count: number): Promise<ChangeNotice> {
  const deadline = nowInstant().add({ seconds: 2 });
  while (seed.notices.length < count) {
    if (Temporal.Instant.compare(nowInstant(), deadline) > 0) {
      throw new Error(`Only ${String(seed.notices.length)} notices arrived.`);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
  const notice = seed.notices[count - 1];
  if (notice === undefined) throw new Error("No notice.");
  return notice;
}

/**
 * Waits until every notice committed so far has arrived, so a test can tell that a write announced nothing: it
 * publishes a marker and waits for it, and notices reach a listener in commit order.
 *
 * @param seed - The seed.
 * @returns Resolves once the marker is in `seed.notices`.
 * @throws Error when the marker doesn't arrive.
 *
 * Side effects: one `household` notice, the marker.
 */
export async function settleNotices(seed: EventSeed): Promise<void> {
  const marker = uuidv7();
  await getDb().$transaction((tx) => publishChange(tx, ["household"], [marker]));
  const deadline = nowInstant().add({ seconds: 2 });
  while (!seed.notices.some((notice) => notice.ids?.includes(marker))) {
    if (Temporal.Instant.compare(nowInstant(), deadline) > 0) {
      throw new Error("The marker notice didn't arrive.");
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
}
