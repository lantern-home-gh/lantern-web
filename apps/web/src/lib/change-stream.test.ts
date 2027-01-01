// change-stream.test.ts: a notice refreshes its entities' queries and no others, a first fetch included, in one batch
// with the refreshes beside it; reconnects back off with jitter; and a failed stream is told from a signed-out one.

// The entities' queries: `me`, the events, countdowns, and chores for members, countdowns for events, the weather for
// the household, the lists for items, keywords, and products, the meal plan for recipes and slots, and the recipes for
// entries and slots.

import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import {
  RECONNECT_MAX_MS,
  REFRESH_WINDOW_MS,
  applyChangeNotice,
  reconnectDelay,
  refreshQueries,
  refusedForCredentials,
  requestRefresh,
} from "./change-stream";
import { waitForRetry } from "./image-retry";
import { queryKeys } from "./query-keys";

describe("applyChangeNotice", () => {
  it("marks the named entities' queries and `me` stale, and leaves the rest fresh", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.members.list(true), []);
    client.setQueryData(queryKeys.me, { user: null, member: null });
    client.setQueryData(queryKeys.household, { name: "x" });
    client.setQueryData(["event", "range", { start: "a" }], []);

    await applyChangeNotice(client, { entities: ["event"], ids: ["1"] });
    expect(client.getQueryState(["event", "range", { start: "a" }])?.isInvalidated).toBe(true);
    expect(client.getQueryState(queryKeys.members.list(true))?.isInvalidated).toBe(false);
    expect(client.getQueryState(queryKeys.me)?.isInvalidated).toBe(false);

    await applyChangeNotice(client, { entities: ["member"] });
    expect(client.getQueryState(queryKeys.members.list(true))?.isInvalidated).toBe(true);
    expect(client.getQueryState(queryKeys.me)?.isInvalidated).toBe(true);
    expect(client.getQueryState(queryKeys.household)?.isInvalidated).toBe(false);
  });

  // Member writes publish only `member`, but birthdays (MEM-3), birthday countdowns (CAL-10), and a day of chores'
  // columns (CHR-3) come from the members, so a display showing them went stale until a reconnect (#1343).
  it("refreshes the events, countdowns, and chores when a member changes, and not the rest", async () => {
    const client = new QueryClient();
    const derived = [
      queryKeys.events.range("a", "b"),
      queryKeys.countdowns.list,
      queryKeys.chores.day("2031-03-12"),
    ];
    for (const key of derived) client.setQueryData(key, []);
    client.setQueryData(queryKeys.lists.board, []);
    await applyChangeNotice(client, { entities: ["member"], ids: ["m1"] });
    for (const key of derived) {
      expect(client.getQueryState(key)?.isInvalidated, key[0]).toBe(true);
    }
    expect(client.getQueryState(queryKeys.lists.board)?.isInvalidated).toBe(false);
  });

  // A countdown to an event follows its next occurrence (CAL-10), so an event change can move it.
  it("refreshes the countdowns when events change", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.countdowns.list, []);
    await applyChangeNotice(client, { entities: ["event"] });
    expect(client.getQueryState(queryKeys.countdowns.list)?.isInvalidated).toBe(true);
  });

  // Turning weather off or moving the household changes what the weather routes answer before the worker runs (CAL-3).
  it("refreshes the weather when the household changes", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.weather.current, { status: "ok" });
    await applyChangeNotice(client, { entities: ["household"] });
    expect(client.getQueryState(queryKeys.weather.current)?.isInvalidated).toBe(true);
  });

  // An adjustment publishes only `points`, but the Chores screen shows each column's balance from the day (CHR-3).
  it("refreshes the chores when points change", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.chores.day("2031-03-12"), {});
    await applyChangeNotice(client, { entities: ["points"] });
    expect(client.getQueryState(queryKeys.chores.day("2031-03-12"))?.isInvalidated).toBe(true);
  });

  // The day carries each column's routines and their runs (CHR-5).
  it("refreshes the chores when routines change", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.chores.day("2031-03-12"), {});
    await applyChangeNotice(client, { entities: ["routine"] });
    expect(client.getQueryState(queryKeys.chores.day("2031-03-12"))?.isInvalidated).toBe(true);
  });

  // The day carries each column's savings goal, with its reward's title and cost (RWD-5).
  it("refreshes the chores when a reward or a goal changes", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.chores.day("2031-03-12"), {});
    await applyChangeNotice(client, { entities: ["reward"] });
    expect(client.getQueryState(queryKeys.chores.day("2031-03-12"))?.isInvalidated).toBe(true);
  });

  // The board carries every list's items, so an item added on a phone must refresh it on a display (LST-1, LST-5).
  it("refreshes the lists when items change", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.lists.board, []);
    await applyChangeNotice(client, { entities: ["list_item"] });
    expect(client.getQueryState(queryKeys.lists.board)?.isInvalidated).toBe(true);
  });

  // A week shows its recipes' titles and photos, and only shown slots (MEAL-1, MEAL-2).
  it("refreshes the meal plan when a recipe or a slot changes", async () => {
    for (const entity of ["recipe", "meal_slot"] as const) {
      const client = new QueryClient();
      client.setQueryData(queryKeys.mealPlan.week("2031-03-10"), {});
      await applyChangeNotice(client, { entities: [entity] });
      expect(
        client.getQueryState(queryKeys.mealPlan.week("2031-03-10"))?.isInvalidated,
        entity,
      ).toBe(true);
    }
  });

  // A recipe's last made and times made count the plan's past days, in shown slots (MEAL-3, #343).
  it("refreshes the recipes when an entry or a slot changes", async () => {
    for (const entity of ["meal_entry", "meal_slot"] as const) {
      const client = new QueryClient();
      client.setQueryData(queryKeys.recipes.list, []);
      client.setQueryData(queryKeys.recipes.detail("r1"), {});
      await applyChangeNotice(client, { entities: [entity] });
      for (const key of [queryKeys.recipes.list, queryKeys.recipes.detail("r1")]) {
        expect(client.getQueryState(key)?.isInvalidated, `${entity} ${key.join("/")}`).toBe(true);
      }
    }
  });

  // The Meals calendar shows the plan's meals in shown slots, titled by their recipes (MEAL-5); hiding a slot removes
  // its meals from the calendar.
  it("MEAL-5: refreshes the events when an entry, a slot, or a recipe changes", async () => {
    for (const entity of ["meal_entry", "meal_slot", "recipe"] as const) {
      const client = new QueryClient();
      const range = queryKeys.events.range("2031-03-10T00:00:00Z", "2031-03-17T00:00:00Z");
      client.setQueryData(range, []);
      await applyChangeNotice(client, { entities: [entity] });
      expect(client.getQueryState(range)?.isInvalidated, entity).toBe(true);
    }
  });

  // Items show their product's name and category (LST-10): a product's rename or recategorization changes the boards.
  it("LST-10: refreshes the lists when a product changes", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.lists.board, []);
    await applyChangeNotice(client, { entities: ["product"] });
    expect(client.getQueryState(queryKeys.lists.board)?.isInvalidated).toBe(true);
  });

  // The To-dos calendar shows the unchecked, dated to-dos on live to-do lists (LST-8): checking, dating, or deleting
  // one, or deleting its list, changes the calendar.
  it("LST-8: refreshes the events when a to-do or a list changes", async () => {
    for (const entity of ["list_item", "list"] as const) {
      const client = new QueryClient();
      const range = queryKeys.events.range("2031-03-10T00:00:00Z", "2031-03-17T00:00:00Z");
      client.setQueryData(range, []);
      await applyChangeNotice(client, { entities: [entity] });
      expect(client.getQueryState(range)?.isInvalidated, entity).toBe(true);
    }
  });
});

describe("images that failed", () => {
  it("PHO-4: ask again on an Immich or a photo notice, and on no other", async () => {
    const ask = vi.fn();
    const stop = waitForRetry(ask);
    await applyChangeNotice(new QueryClient(), { entities: ["event", "album"] });
    expect(ask).not.toHaveBeenCalled();
    await applyChangeNotice(new QueryClient(), { entities: ["immich"] });
    expect(ask).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe("refreshQueries", () => {
  // A display's first fetch of the board was under way when a list was added elsewhere: invalidation let that fetch
  // finish, and its answer, read before the change, cleared the invalidation, so the display never showed the list
  // (#480). Cancelling that fetch instead left the board empty until a restart answered, and empty for good when the
  // connection dropped meanwhile (#489).
  it("fetches a first fetch under way again once it's in, keeping its answer meanwhile", async () => {
    const client = new QueryClient();
    const answers: ((value: string) => void)[] = [];
    const observer = new QueryObserver(client, {
      queryKey: queryKeys.lists.board,
      queryFn: () =>
        new Promise<string>((resolve) => {
          answers.push(resolve);
        }),
    });
    const unsubscribe = observer.subscribe(() => undefined);
    expect(answers).toHaveLength(1);

    const refreshed = applyChangeNotice(client, { entities: ["list"] });
    answers[0]?.("read before the change");
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    // The first answer shows while the second is fetched, so a lost connection still leaves something to show.
    expect(client.getQueryData(queryKeys.lists.board)).toBe("read before the change");
    answers[1]?.("read after it");
    await refreshed;
    expect(client.getQueryData(queryKeys.lists.board)).toBe("read after it");
    unsubscribe();
  });

  it("fetches a query that has data once, as invalidation does", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.lists.board, "shown");
    let calls = 0;
    const observer = new QueryObserver(client, {
      queryKey: queryKeys.lists.board,
      queryFn: () => {
        calls += 1;
        return Promise.resolve("again");
      },
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await refreshQueries(client, { queryKey: queryKeys.lists.all });
    expect(calls).toBe(1);
    expect(client.getQueryData(queryKeys.lists.board)).toBe("again");
    unsubscribe();
  });
});

/**
 * Waits.
 *
 * @param ms - Milliseconds.
 * @returns Resolves after them.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * An observed query that counts its fetches, as a screen showing it would keep it active.
 *
 * @param client - The query client.
 * @param queryKey - The key.
 * @param answer - What each fetch answers; a counter's value by default.
 * @returns How many fetches started so far, and a function that stops observing.
 */
function countedQuery(
  client: QueryClient,
  queryKey: QueryKey,
  answer: (fetch: number) => Promise<unknown> = (fetch) => Promise.resolve(fetch),
) {
  client.setQueryData(queryKey, 0);
  let fetches = 0;
  const observer = new QueryObserver(client, {
    queryKey,
    queryFn: () => {
      fetches += 1;
      return answer(fetches);
    },
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => undefined);
  return {
    get fetches() {
      return fetches;
    },
    unsubscribe,
  };
}

describe("requestRefresh", () => {
  // The bug (#1402): a chore's check refetched the day three times, for the write's own refresh, its `chore` notice,
  // and the `points` notice the ledger published in the same transaction.
  it("refetches a chore's day once for a check's own refresh and both its notices", async () => {
    const client = new QueryClient();
    const day = countedQuery(client, queryKeys.chores.day("2031-03-12"));

    const settled = requestRefresh(client, [queryKeys.chores.all]);
    await sleep(5);
    const chore = applyChangeNotice(client, { entities: ["chore"], ids: ["c1"] });
    const points = applyChangeNotice(client, { entities: ["points"], ids: ["m1"] });
    await Promise.all([settled, chore, points]);

    expect(day.fetches).toBe(1);
    expect(client.getQueryData(queryKeys.chores.day("2031-03-12"))).toBe(1);
    day.unsubscribe();
  });

  it("refreshes every key the batch's requests named, not only the first's", async () => {
    const client = new QueryClient();
    const day = countedQuery(client, queryKeys.chores.day("2031-03-12"));
    const balance = countedQuery(client, queryKeys.points.balance("m1"));
    const board = countedQuery(client, queryKeys.lists.board);

    await Promise.all([
      requestRefresh(client, [queryKeys.chores.all]),
      applyChangeNotice(client, { entities: ["points"] }),
    ]);

    expect([day.fetches, balance.fetches, board.fetches]).toEqual([1, 1, 0]);
    for (const query of [day, balance, board]) query.unsubscribe();
  });

  // A notice after the window may be another write's, committed after the batch's refetch read.
  it("refetches again for a request that comes after the window", async () => {
    const client = new QueryClient();
    const board = countedQuery(client, queryKeys.lists.board);

    const first = requestRefresh(client, [queryKeys.lists.all]);
    await sleep(REFRESH_WINDOW_MS + 20);
    await Promise.all([first, applyChangeNotice(client, { entities: ["list"] })]);

    expect(board.fetches).toBe(2);
    board.unsubscribe();
  });

  // Dropping a notice that lands mid-refetch would keep the answer read before its change for good.
  it("fetches once more after a request that arrives while the batch's refetch is under way", async () => {
    const client = new QueryClient();
    const answers: ((value: string) => void)[] = [];
    const board = countedQuery(
      client,
      queryKeys.lists.board,
      () =>
        new Promise<string>((resolve) => {
          answers.push(resolve);
        }),
    );

    const first = requestRefresh(client, [queryKeys.lists.all]);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const second = applyChangeNotice(client, { entities: ["list_item"] });
    answers[0]?.("read before the change");
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.("read after it");
    await Promise.all([first, second]);

    expect(client.getQueryData(queryKeys.lists.board)).toBe("read after it");
    board.unsubscribe();
  });

  // Invalidating `me` and then `me/onboarding` in one go restarted the second's refetch.
  it("refetches a query two of the batch's keys match once", async () => {
    const client = new QueryClient();
    const steps = countedQuery(client, queryKeys.onboarding);

    await requestRefresh(client, [queryKeys.onboarding, queryKeys.me]);

    expect(steps.fetches).toBe(1);
    steps.unsubscribe();
  });

  // A `hello` or `reset` refreshes everything, and the keys asked for beside it with it.
  it("refetches each query once when everything is asked for beside some keys", async () => {
    const client = new QueryClient();
    const board = countedQuery(client, queryKeys.lists.board);
    const household = countedQuery(client, queryKeys.household);

    await Promise.all([
      requestRefresh(client, [queryKeys.lists.all]),
      requestRefresh(client),
      requestRefresh(client, [queryKeys.lists.all]),
    ]);

    expect([board.fetches, household.fetches]).toEqual([1, 1]);
    for (const query of [board, household]) query.unsubscribe();
  });

  it("answers at once for no keys", async () => {
    const client = new QueryClient();
    const board = countedQuery(client, queryKeys.lists.board);

    await requestRefresh(client, []);

    expect(board.fetches).toBe(0);
    board.unsubscribe();
  });
});

describe("reconnectDelay", () => {
  it("doubles from a second up to a minute, between half and all of each step", () => {
    const low = () => 0;
    const high = () => 0.999_999;
    expect([0, 1, 2, 3].map((attempt) => reconnectDelay(attempt, low))).toEqual([
      500, 1000, 2000, 4000,
    ]);
    expect(reconnectDelay(0, high)).toBeCloseTo(1000, 0);
    expect(reconnectDelay(6, high)).toBeCloseTo(RECONNECT_MAX_MS, 0);
    expect(reconnectDelay(40, low)).toBe(RECONNECT_MAX_MS / 2);
  });
});

describe("refusedForCredentials", () => {
  // EventSource can't tell a 401 from a dropped network; without this, a signed-out app would wait offline forever.
  it("says refused only when the server answers 401, and cancels the request either way", async () => {
    const signals: AbortSignal[] = [];
    const answering =
      (status: number): typeof fetch =>
      (_input, init) => {
        if (init?.signal) signals.push(init.signal);
        return Promise.resolve(new Response(null, { status }));
      };
    expect(await refusedForCredentials(answering(401))).toBe(true);
    expect(await refusedForCredentials(answering(200))).toBe(false);
    expect(await refusedForCredentials(answering(502))).toBe(false);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it("says not refused when the server can't be reached", async () => {
    expect(
      await refusedForCredentials(() => Promise.reject(new TypeError("Failed to fetch"))),
    ).toBe(false);
  });
});
