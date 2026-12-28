// api-mutation.test.ts: writes in one series reach the server one at a time, in order, and only the last refreshes;
// a write and the notices that arrive with it refetch each query once.

import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiMutationOptions } from "./api-mutation";
import { applyChangeNotice } from "./change-stream";
import { queryKeys } from "./query-keys";

const clients: QueryClient[] = [];

/**
 * A query client, cleared after each test.
 *
 * @returns The client.
 */
function newClient(): QueryClient {
  const client = new QueryClient();
  clients.push(client);
  return client;
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

/**
 * A request that waits until the test answers it, recording what was sent.
 *
 * @returns The request, what it sent in order, and the answers to call in the same order.
 */
function heldRequests() {
  const sent: string[] = [];
  const answers: (() => void)[] = [];
  const run = (input: { readonly stage: string }) =>
    new Promise<void>((resolve) => {
      sent.push(input.stage);
      answers.push(resolve);
    });
  return { run, sent, answers };
}

describe("apiMutationOptions", () => {
  // Skip, then Undo at once: sent together, the server could apply Undo first and keep Skip; and Skip's refetch could
  // land after Undo's optimistic stage and put Skip's back.
  it("runs a series' writes one at a time, in order, and only the last one refreshes", async () => {
    const client = newClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { run, sent, answers } = heldRequests();
    const options = apiMutationOptions(client, run, ["me"], { serial: "onboarding" });

    const skip = new MutationObserver(client, options).mutate({ stage: "done" });
    const undo = new MutationObserver(client, options).mutate({ stage: "checklist" });
    await vi.waitFor(() => {
      expect(sent).toEqual(["done"]);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
    expect(sent).toEqual(["done"]);

    answers[0]?.();
    await skip;
    await vi.waitFor(() => {
      expect(sent).toEqual(["done", "checklist"]);
    });
    expect(invalidate).not.toHaveBeenCalled();

    answers[1]?.();
    await undo;
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  // Both refresh, in the one batch their answers arrive in (#1402).
  it("runs writes outside a series at once, refreshing once when they land together", async () => {
    const client = newClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { run, sent, answers } = heldRequests();
    const options = apiMutationOptions(client, run, ["me"]);

    const first = new MutationObserver(client, options).mutate({ stage: "done" });
    const second = new MutationObserver(client, options).mutate({ stage: "checklist" });
    await vi.waitFor(() => {
      expect(sent).toEqual(["done", "checklist"]);
    });
    for (const answer of answers) answer();
    await Promise.all([first, second]);

    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  // The bug (#1402): a write refetched its queries when its answer arrived, and again for the notice its transaction
  // published, which reaches the page at about the same time; on the demo's server, which answers one request at a
  // time, every write took twice as long to show.
  it("refetches each query once for a write and the notice that arrives with it", async () => {
    const client = newClient();
    const fetched: string[] = [];
    const stops = [queryKeys.recipes.list, queryKeys.recipes.detail("r1")].map((queryKey) => {
      client.setQueryData(queryKey, "cached");
      return new QueryObserver(client, {
        queryKey,
        queryFn: () => {
          fetched.push(queryKey.join("/"));
          return Promise.resolve("fetched");
        },
        staleTime: Infinity,
      }).subscribe(() => undefined);
    });
    const options = apiMutationOptions(client, () => Promise.resolve(), ["recipe"]);

    const saved = new MutationObserver(client, options).mutate({ title: "Tacos" });
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    const noticed = applyChangeNotice(client, { entities: ["recipe"], ids: ["r1"] });
    await Promise.all([saved, noticed]);

    expect(fetched).toEqual(["recipe/list", "recipe/detail/r1"]);
    for (const stop of stops) stop();
  });
});
