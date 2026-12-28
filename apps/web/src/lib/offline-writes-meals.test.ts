// offline-writes-meals.test.ts: meal-entry writes against a stubbed network: offline they queue and replay in order
// with their keys; a write the server refuses (a meal deleted elsewhere, 404) is dropped and the next one runs.

// Writes restored after a reload show in the week's overlay; and bodies are checked as they queue.

import {
  QueryObserver,
  dehydrate,
  hydrate,
  onlineManager,
  type QueryClient,
} from "@tanstack/react-query";
import { IDEMPOTENCY_KEY_HEADER, PROBLEM_CONTENT_TYPE, Temporal, type MealWeek } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyChangeNotice } from "./change-stream";
import { deserializeCache, serializeCache } from "./offline-cache";
import { applyPendingMealWrites, type MealWriteVariables } from "./offline-meals";
import { isOfflineWrite, listPendingWrites, runOfflineWrite } from "./offline-writes";
import { MEAL_WRITES, entryPatchBody, newEntryBody } from "./offline-writes-meals";
import { createQueryClient } from "./query-client";
import { queryKeys } from "./query-keys";

const DINNER = "0190f3a0-0000-7000-8000-0000000000d1";
const ENTRY = "0190f3a0-0000-7000-8000-0000000000e1";
const start = Temporal.PlainDate.from("2031-03-10");
const WEEK: MealWeek = {
  start,
  days: Array.from({ length: 7 }, (_, n) => start.add({ days: n })),
  entries: [],
};

// The entry the server answers with.
const saved = {
  id: ENTRY,
  date: "2031-03-11",
  slotId: DINNER,
  recipe: null,
  freeText: "Fish",
  notes: null,
  memberIds: [],
};

let client: QueryClient;
let requests: { method: string; url: string; key: string | null; body: unknown }[];
let answer: (method: string) => Response;

beforeEach(() => {
  client = createQueryClient();
  client.mount();
  client.setQueryData(queryKeys.mealPlan.week("2031-03-10"), WEEK);
  requests = [];
  answer = (method) =>
    method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(saved);
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      const method = init.method ?? "GET";
      if (method === "GET") {
        return Promise.resolve(
          Response.json({ ...WEEK, start: "2031-03-10", days: WEEK.days.map(String) }),
        );
      }
      requests.push({
        method,
        url,
        key: new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER),
        body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
      });
      return Promise.resolve(answer(method));
    }),
  );
  onlineManager.setOnline(false);
});

afterEach(() => {
  client.unmount();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  client.clear();
});

const add = (key: string) =>
  runOfflineWrite(client, MEAL_WRITES.createEntry, {
    idempotencyKey: key,
    body: {
      id: ENTRY,
      date: Temporal.PlainDate.from("2031-03-11"),
      slotId: DINNER,
      freeText: "Fish",
      memberIds: [],
    },
    label: "Fish",
  });

describe("queued meal writes", () => {
  it("APP-3: queue offline and replay in order with their keys", async () => {
    await add("k1");
    await runOfflineWrite(client, MEAL_WRITES.updateEntry, {
      idempotencyKey: "k2",
      entryId: ENTRY,
      body: { notes: "Lemon" },
      label: "Fish",
    });
    await runOfflineWrite(client, MEAL_WRITES.deleteEntry, {
      idempotencyKey: "k3",
      entryId: ENTRY,
      label: "Fish",
    });
    expect(requests).toEqual([]);
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests.map((request) => [request.method, request.url, request.key])).toEqual([
        ["POST", "/api/v1/meal-entries", "k1"],
        ["PATCH", `/api/v1/meal-entries/${ENTRY}`, "k2"],
        ["DELETE", `/api/v1/meal-entries/${ENTRY}`, "k3"],
      ]);
    });
    expect(requests[0]?.body).toMatchObject({ date: "2031-03-11", freeText: "Fish" });
    expect(requests[1]?.body).toEqual({ notes: "Lemon" });
  });

  it("APP-3: drops a write the server refuses and runs the next", async () => {
    void runOfflineWrite(client, MEAL_WRITES.deleteEntry, {
      idempotencyKey: "k4",
      entryId: ENTRY,
      label: "Fish",
    }).catch(() => undefined);
    void add("k5");
    answer = (method) =>
      method === "DELETE"
        ? new Response(JSON.stringify({ type: "about:blank", title: "Not found", status: 404 }), {
            status: 404,
            headers: { "Content-Type": PROBLEM_CONTENT_TYPE },
          })
        : Response.json(saved);
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests.map((request) => request.method)).toEqual(["DELETE", "POST"]);
    });
  });

  it("APP-3: shows writes restored after a reload in the week's overlay", async () => {
    await add("k6");
    const text = serializeCache({
      timestamp: 1,
      buster: "1",
      clientState: dehydrate(client, {
        shouldDehydrateMutation: (mutation) => isOfflineWrite(mutation),
      }),
    });
    const after = createQueryClient();
    hydrate(after, deserializeCache(text).clientState);
    const writes = listPendingWrites<MealWriteVariables>(after, "meal_entry");
    const shown = applyPendingMealWrites(
      WEEK,
      writes,
      [],
      [{ id: DINNER, kind: "dinner", name: null, color: "coral", sortOrder: 0, visible: true }],
    );
    expect(shown.map((entry) => [entry.freeText, entry.pending])).toEqual([["Fish", true]]);
    after.clear();
  });

  // The bug (#1402): the write refetched the week when it settled, and again for its `meal_entry` notice, which reaches
  // the page with the server's answer; the notice's refresh of the week's recipes now joins the same batch.
  it("fetches the week and each of its recipes once for a write and its notice", async () => {
    const fetched: string[] = [];
    client.setQueryData(queryKeys.recipes.detail("r1"), {});
    const stops = [queryKeys.mealPlan.week("2031-03-10"), queryKeys.recipes.detail("r1")].map(
      (queryKey) =>
        new QueryObserver(client, {
          queryKey,
          queryFn: () => {
            fetched.push(queryKey.join("/"));
            return Promise.resolve(client.getQueryData(queryKey));
          },
          staleTime: Infinity,
        }).subscribe(() => undefined),
    );
    // The stream delivers the commit's notice as the server answers.
    answer = () => {
      void applyChangeNotice(client, { entities: ["meal_entry"], ids: [ENTRY] });
      return Response.json(saved);
    };
    onlineManager.setOnline(true);

    await expect(add("k6")).resolves.toBe("saved");

    expect(fetched).toEqual(["meal_entry/week/2031-03-10", "recipe/detail/r1"]);
    for (const stop of stops) stop();
  });
});

// The editor hands over decoded values, a Temporal.PlainDate among them; checking them as wire text refused every
// meal before it was sent (#319).
describe("meal bodies as they queue", () => {
  it("accepts a day as a Temporal.PlainDate, trims, and mints a UUIDv7 id", () => {
    const body = newEntryBody({
      date: start,
      slotId: DINNER,
      freeText: " Leftovers ",
      memberIds: [],
    });
    expect(body.date.equals(start)).toBe(true);
    expect(body.freeText).toBe("Leftovers");
    expect(body.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
  });

  it("refuses what the API would: no words, or a recipe and words together", () => {
    expect(() =>
      newEntryBody({ date: start, slotId: DINNER, freeText: "  ", memberIds: [] }),
    ).toThrow();
    expect(() =>
      newEntryBody({
        date: start,
        slotId: DINNER,
        recipeId: ENTRY,
        freeText: "Fish",
        memberIds: [],
      }),
    ).toThrow();
  });

  it("accepts a move to another day", () => {
    const tuesday = start.add({ days: 1 });
    expect(entryPatchBody({ date: tuesday }).date?.equals(tuesday)).toBe(true);
  });
});
