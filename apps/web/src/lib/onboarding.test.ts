// onboarding.test.ts: a stage write shows in the cached /me at once and holds over the server's old stage, a restored
// /me never counts as fetched during this page load, and the welcome's focus request is taken once.

import { dehydrate, hydrate, QueryClient, QueryObserver } from "@tanstack/react-query";
import { nowInstant, type MeResponse } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchedSince,
  heldOnboardingStage,
  onboardingStageOf,
  requestCardFocus,
  setCachedOnboardingStage,
  startOnboardingWrite,
  takeCardFocus,
} from "./onboarding";
import { queryKeys } from "./query-keys";

const ME: MeResponse = {
  user: { id: "user-jo", email: "jo@example.com", name: "Jo" },
  member: null,
  environment: "prod",
  passwordChangeRequired: false,
  onboarding: "welcome",
};

/**
 * The fixture for another login. The held stage is the module's, kept across tests, so each test that writes one uses
 * a login of its own.
 *
 * @param userId - The login's id.
 * @returns The signed-in person, at the welcome.
 */
function meFor(userId: string): MeResponse {
  return { ...ME, user: { ...ME.user, id: userId } };
}

const clients: QueryClient[] = [];

/**
 * A query client that never retries, cleared after each test.
 *
 * @returns The client.
 */
function newClient(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return client;
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe("setCachedOnboardingStage", () => {
  it("SET-6: puts the stage into the cached /me and keeps the rest of it", async () => {
    const client = newClient();
    client.setQueryData(queryKeys.me, ME);

    await setCachedOnboardingStage(client, "done");

    expect(client.getQueryData(queryKeys.me)).toEqual({ ...ME, onboarding: "done" });
  });

  it("sets nothing when no /me is cached", async () => {
    const client = newClient();

    await setCachedOnboardingStage(client, "checklist");

    expect(client.getQueryData(queryKeys.me)).toBeUndefined();
  });

  // A refetch asked before the write would land with the old stage and open the welcome again; cancelling it reverts
  // the query, and the stage is set after the revert, so it stays.
  it("SET-6: keeps the new stage over a /me refetch that was already under way", async () => {
    const client = newClient();
    client.setQueryData(queryKeys.me, ME);
    let answer: ((me: MeResponse) => void) | undefined;
    const refetch = client.query({
      queryKey: queryKeys.me,
      queryFn: () =>
        new Promise<MeResponse>((resolve) => {
          answer = resolve;
        }),
      staleTime: 0,
    });

    await setCachedOnboardingStage(client, "done");
    answer?.(ME);
    await refetch.catch(() => undefined);

    expect(client.getQueryData<MeResponse>(queryKeys.me)?.onboarding).toBe("done");
    expect(client.getQueryState(queryKeys.me)?.fetchStatus).toBe("idle");
  });

  it("leaves the first steps' fetch alone", async () => {
    const client = newClient();
    client.setQueryData(queryKeys.me, ME);
    const steps = client.query({
      queryKey: queryKeys.onboarding,
      queryFn: () => Promise.resolve([{ id: "event", done: true }]),
    });

    await setCachedOnboardingStage(client, "checklist");

    await expect(steps).resolves.toEqual([{ id: "event", done: true }]);
  });
});

describe("startOnboardingWrite", () => {
  // Sending first, or without waiting for the cancel, would let a /me fetch under way land with the old stage after
  // the request went out, and open the welcome again until the write's own refetch.
  it("SET-6: sends { stage } once, after the cached /me holds it, with a /me fetch under way", async () => {
    const client = newClient();
    client.setQueryData(queryKeys.me, meFor("user-ana"));
    let answer: ((me: MeResponse) => void) | undefined;
    const refetch = client.query({
      queryKey: queryKeys.me,
      queryFn: () =>
        new Promise<MeResponse>((resolve) => {
          answer = resolve;
        }),
      staleTime: 0,
    });
    const cachedWhenSent: unknown[] = [];
    const send = vi.fn(() => {
      cachedWhenSent.push(client.getQueryData<MeResponse>(queryKeys.me)?.onboarding);
      return Promise.resolve();
    });

    await startOnboardingWrite(client, "done", send);
    answer?.(meFor("user-ana"));
    await refetch.catch(() => undefined);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ stage: "done" });
    expect(cachedWhenSent).toEqual(["done"]);
    expect(client.getQueryData<MeResponse>(queryKeys.me)?.onboarding).toBe("done");
  });

  // The bug: the stage lived only in the cached /me, so the refetch on reconnect put the server's welcome back after
  // an offline Skip, and the welcome opened again by itself.
  it("SET-6: holds a stage whose write failed over the server's old stage for the rest of the page", async () => {
    const client = newClient();
    client.setQueryData(queryKeys.me, meFor("user-sam"));

    await startOnboardingWrite(client, "done", () => Promise.reject(new TypeError("offline")));
    client.setQueryData(queryKeys.me, meFor("user-sam"));

    const me = client.getQueryData<MeResponse>(queryKeys.me);
    expect(me?.onboarding).toBe("welcome");
    expect(me && onboardingStageOf(me, heldOnboardingStage())).toBe("done");
  });

  // Skip, then Undo: Skip's success must not let go of the hold Undo took, or the card would vanish until Undo's
  // write lands.
  it("SET-6: lets the server lead again once the latest write succeeds, and not before", async () => {
    const client = newClient();
    client.setQueryData(queryKeys.me, meFor("user-lee"));
    const answers: (() => void)[] = [];
    const send = () =>
      new Promise<void>((resolve) => {
        answers.push(resolve);
      });

    const skip = startOnboardingWrite(client, "done", send);
    const undo = startOnboardingWrite(client, "checklist", send);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[0]?.();
    await skip;
    expect(heldOnboardingStage()).toEqual({ userId: "user-lee", stage: "checklist" });

    answers[1]?.();
    await undo;
    expect(heldOnboardingStage()).toBeNull();
  });
});

describe("onboardingStageOf", () => {
  it("reads the server's stage with nothing held", () => {
    expect(onboardingStageOf({ ...ME, onboarding: "checklist" }, null)).toBe("checklist");
  });

  it("never shows another login's held stage", () => {
    expect(onboardingStageOf(ME, { userId: "user-someone-else", stage: "done" })).toBe("welcome");
  });

  // An offline cache saved before the stage existed restores /me without the field, whatever its type says.
  it("reads a /me without the field as no stage", () => {
    const old: Partial<MeResponse> = { ...ME };
    delete old.onboarding;
    expect(onboardingStageOf(old as MeResponse, null)).toBeNull();
  });
});

describe("fetchedSince", () => {
  // TanStack's hydrate copies a restored query's saved update count over the empty query the shell's observer made,
  // so isFetchedAfterMount alone would let a stale offline cache open the welcome.
  it("SET-6: is false for a /me restored from the offline cache, and true once the server answers", async () => {
    const since = nowInstant().epochMilliseconds;
    const saved = newClient();
    saved.setQueryData(queryKeys.me, ME, { updatedAt: since - 60_000 });
    const client = newClient();
    const observer = new QueryObserver<MeResponse>(client, {
      queryKey: queryKeys.me,
      queryFn: () => Promise.resolve({ ...ME, onboarding: "done" }),
      enabled: false,
    });
    const unsubscribe = observer.subscribe(() => undefined);

    hydrate(client, dehydrate(saved));
    const restored = observer.getCurrentResult();
    expect(restored.data?.onboarding).toBe("welcome");
    expect(restored.isFetchedAfterMount).toBe(true);
    expect(fetchedSince(restored, since)).toBe(false);

    const fetched = await observer.refetch();
    expect(fetched.data?.onboarding).toBe("done");
    expect(fetchedSince(fetched, since)).toBe(true);
    unsubscribe();
  });

  it("is false before the first answer", () => {
    const since = nowInstant().epochMilliseconds;
    const observer = new QueryObserver<MeResponse>(newClient(), {
      queryKey: queryKeys.me,
      enabled: false,
    });

    expect(fetchedSince(observer.getCurrentResult(), since)).toBe(false);
  });
});

describe("the welcome's focus hand-off", () => {
  it("SET-7: gives the card the focus once per request", () => {
    expect(takeCardFocus()).toBe(false);
    requestCardFocus();
    expect(takeCardFocus()).toBe(true);
    expect(takeCardFocus()).toBe(false);
  });
});
