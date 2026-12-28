// demo-tries.test.ts: the demo's Things to try: each ticked by its own queued write's success, never by a failure,
// and none leading to a write the demo leaves out.

import { MutationCache, QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { demoServes } from "@/demo/choices";
import { CHORE_WRITES } from "@/lib/offline-writes-chores";
import { EVENT_WRITES } from "@/lib/offline-writes-events";
import { LIST_WRITES } from "@/lib/offline-writes-lists";
import { MEAL_WRITES } from "@/lib/offline-writes-meals";
import { DEMO_TRIES, resetDemoTries, triedNow, tryForWrite, watchDemoTries } from "./demo-tries";

afterEach(() => {
  resetDemoTries();
});

describe("DEMO_TRIES", () => {
  // Renaming a queued write's key would stop its try ticking without a word.
  it("SET-7: ticks on the queued writes' own keys", () => {
    expect(DEMO_TRIES.map((entry) => entry.write)).toEqual([
      CHORE_WRITES.complete,
      LIST_WRITES.createItem,
      MEAL_WRITES.createEntry,
      EVENT_WRITES.createEvent,
    ]);
    expect(tryForWrite(LIST_WRITES.createItem)).toBe("try-grocery");
    expect(tryForWrite(["offline-write", "list_item", "delete"])).toBeNull();
    expect(tryForWrite(undefined)).toBeNull();
  });

  // A try that led to a write the demo leaves out would end on a refusal with no words yet (#1299).
  it("SITE-6: leads only to writes the demo serves", () => {
    expect(demoServes("chores/[id]/occurrences/[occurrence]/complete", "POST")).toBe(true);
    expect(demoServes("lists/[id]/items", "POST")).toBe(true);
    expect(demoServes("meal-entries", "POST")).toBe(true);
    expect(demoServes("events", "POST")).toBe(true);
  });
});

describe("watchDemoTries", () => {
  it("SET-7: ticks a try once on its write's success, and not on a failure", async () => {
    const cache = new MutationCache();
    const client = new QueryClient({ mutationCache: cache });
    const tried: string[] = [];
    const stop = watchDemoTries(cache, (id) => tried.push(id));
    const run = (key: readonly unknown[], fn: () => Promise<unknown>) =>
      cache
        .build(client, { mutationKey: [...key], mutationFn: fn, retry: false })
        .execute(undefined);

    await expect(
      run(MEAL_WRITES.createEntry, () => Promise.reject(new Error("no"))),
    ).rejects.toThrow();
    expect(tried).toEqual([]);
    await run(MEAL_WRITES.createEntry, () => Promise.resolve("ok"));
    await run(MEAL_WRITES.createEntry, () => Promise.resolve("ok"));
    expect(tried).toEqual(["try-meal"]);
    expect([...triedNow()]).toEqual(["try-meal"]);
    stop();
  });
});
