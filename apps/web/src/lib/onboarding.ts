// onboarding.ts: the client's side of a member's first run: which stage to show, writing a new one, and the focus the
// welcome hands to the Getting started card.

// The stage lives on the server, per member, and arrives on `/me` (docs/decisions/1317-onboarding.md). Writes are
// optimistic, not queued: the stage is held in this page and put into the cached `/me` first, so the welcome or card
// closes at once and the offline cache agrees, and then the write goes out once. Offline it fails at once, and the
// held stage outlasts every `/me` refetch until the page reloads.

"use client";

import { useQueryClient, type QueryClient, type QueryObserverResult } from "@tanstack/react-query";
import {
  apiFetch,
  onboardingStageResponseSchema,
  type MeResponse,
  type OnboardingStage,
  type OnboardingUpdate,
} from "@app/shared";
import { useCallback, useSyncExternalStore } from "react";
import { useApiMutation } from "./api-mutation";
import { queryKeys } from "./query-keys";
import { useDemoMode } from "./demo-mode";
import {
  demoMemoryFor,
  demoStage,
  readDemoOnboarding,
  writeDemoOnboarding,
} from "./demo-onboarding";

/** A stage this page shows over the server's, for one login. */
export interface HeldOnboardingStage {
  /** The login that wrote it, so a different person signed in to the same page never sees it. */
  readonly userId: string;
  /** The stage written. */
  readonly stage: OnboardingStage;
}

/**
 * The stage the latest write holds, from its press until the server has it, or for the rest of the page if it failed.
 * The cached `/me` alone can't hold it: a reconnect, a return to the tab, or any `member` notice refetches `/me`, and
 * after a failed write that brings the old stage back, which would open the welcome again by itself.
 */
let held: HeldOnboardingStage | null = null;

/** The renders reading {@link held}, told when it changes. */
const heldListeners = new Set<() => void>();

/**
 * Listens for changes to the held stage, for `useSyncExternalStore`.
 *
 * @param listener - Called after each change.
 * @returns Stops listening.
 */
function subscribeHeldStage(listener: () => void): () => void {
  heldListeners.add(listener);
  return () => {
    heldListeners.delete(listener);
  };
}

/**
 * The stage this page holds over the server's, if any.
 *
 * @returns The held stage and its login, or null.
 */
export function heldOnboardingStage(): HeldOnboardingStage | null {
  return held;
}

/**
 * The held stage during server rendering and hydration, before any write: none.
 *
 * @returns Null.
 */
function noHeldStage(): null {
  return null;
}

/**
 * Replaces the held stage and tells the renders reading it.
 *
 * @param next - The new held stage, or null to let the server's lead again.
 */
function setHeldStage(next: HeldOnboardingStage | null): void {
  held = next;
  for (const listener of heldListeners) listener();
}

/**
 * The stage to show a person, given what this page holds: its held stage for that login, else the server's.
 *
 * NOTE: a `/me` restored from an offline cache saved before the stage existed isn't parsed again (offline-cache.ts),
 * so its field is missing whatever its type says. That reads as no stage, so nothing opens, and `CACHE_VERSION` needs
 * no bump; the next `/me` from the server brings the stage.
 *
 * @param me - The signed-in person.
 * @param hold - The stage this page holds, from {@link heldOnboardingStage}.
 * @returns The stage, or null for none: a login without a member, an older server, or an old cached `/me`.
 */
export function onboardingStageOf(
  me: MeResponse,
  hold: HeldOnboardingStage | null,
): OnboardingStage | null {
  if (hold !== null && hold.userId === me.user.id) return hold.stage;
  return me.onboarding ?? null;
}

/**
 * The stage of the first run to show the signed-in person: the one this page's latest write holds, else `/me`'s; in the
 * browser demo, adjusted by its per-browser memory (`demoStage`), so Start over doesn't greet a visitor twice.
 *
 * @param me - The signed-in person; none where nobody is, such as on a display, which has no stage.
 * @returns The stage, or null for none (see {@link onboardingStageOf}).
 */
export function useOnboardingStage(me: MeResponse | undefined): OnboardingStage | null {
  const hold = useSyncExternalStore(subscribeHeldStage, heldOnboardingStage, noHeldStage);
  const demo = useDemoMode();
  const stage = me === undefined ? null : onboardingStageOf(me, hold);
  // The memory is written beside every stage write, which notifies through the hold, so it's read fresh here.
  return demo ? demoStage(stage, readDemoOnboarding()) : stage;
}

/**
 * Whether a query's data came from the server since a moment: for `/me`, the welcome's guard that it opens only on a
 * stage fetched during this page load, never on a stale offline cache.
 *
 * `isFetchedAfterMount` alone isn't enough. The shell's observer is made before the offline cache is restored, and
 * restoring a query copies its saved update count over the empty one (TanStack's `hydrate`), so a restored `/me`
 * reads as fetched after mount. Its `dataUpdatedAt` is the saved one, from before this page, which tells them apart.
 *
 * @param query - The query's result, as an observer made when the page loaded reads it.
 * @param since - When that observer was made, in epoch milliseconds.
 * @returns True once a fetch (or a write to the cache) since then has given the query its data.
 */
export function fetchedSince(
  query: Pick<QueryObserverResult, "isFetchedAfterMount" | "dataUpdatedAt">,
  since: number,
): boolean {
  return query.isFetchedAfterMount && query.dataUpdatedAt >= since;
}

/**
 * Puts a stage into the cached `/me`, so the offline cache agrees with the stage a write holds ({@link startOnboardingWrite}).
 *
 * A `/me` refetch already under way is cancelled first: it was asked before the write, so it would land with the old
 * stage and open the welcome or card again until the write's own refetch. Cancelling puts the query back as it was,
 * and only then is the new stage set, so the revert can't overwrite it.
 *
 * Side effects: cancels any `/me` fetch in flight and changes the cached `/me`; with nothing cached, sets nothing.
 *
 * @param client - The query client.
 * @param stage - The stage to show.
 * @returns Resolves once the cache holds the stage.
 */
export async function setCachedOnboardingStage(
  client: QueryClient,
  stage: OnboardingStage,
): Promise<void> {
  await client.cancelQueries({ queryKey: queryKeys.me, exact: true });
  client.setQueryData<MeResponse>(queryKeys.me, (me) =>
    me === undefined ? undefined : { ...me, onboarding: stage },
  );
}

/**
 * Starts a stage write, the body of {@link useSetOnboarding}: holds the stage in this page, puts it into the cached
 * `/me`, and only then sends it, once.
 *
 * A failed write isn't rolled back: the stage stays held for the rest of the page, so a Skip made offline doesn't
 * bring the welcome straight back when `/me` refetches, and the server's stage returns on the next page load
 * (docs/decisions/1317-onboarding.md). A write that succeeds lets the server's stage lead again, notices from the
 * person's other devices included, unless a later write has taken over meanwhile.
 *
 * Side effects: changes the held stage and the cached `/me` (see {@link setCachedOnboardingStage}), and calls `send`.
 *
 * @param client - The query client.
 * @param stage - The stage to show.
 * @param send - Sends `PUT /me/onboarding`; resolves once the server has it and `/me` is refreshed.
 * @returns Resolves once the write has settled; it never rejects, since a failure only keeps the stage held.
 */
export async function startOnboardingWrite(
  client: QueryClient,
  stage: OnboardingStage,
  send: (body: OnboardingUpdate) => Promise<unknown>,
): Promise<void> {
  const userId = client.getQueryData<MeResponse>(queryKeys.me)?.user.id;
  // A new object each time: a write lets go only of its own hold, never of a later write's for the same stage.
  const hold = userId === undefined ? null : { userId, stage };
  if (hold !== null) setHeldStage(hold);
  await setCachedOnboardingStage(client, stage);
  try {
    await send({ stage });
  } catch {
    return;
  }
  if (hold !== null && held === hold) setHeldStage(null);
}

/**
 * Moves the signed-in member to a stage of their first run, through {@link startOnboardingWrite}: held and cached
 * first, then `PUT /me/onboarding` with one Idempotency-Key per attempt, refreshing `me` (and the first steps under
 * it) once the server has it.
 *
 * The writes run as one series (`serial` in api-mutation.ts), so a Skip and the Undo straight after it reach the
 * server in that order, and Skip's refresh can't land over Undo's stage. The write is sent through `mutateAsync`,
 * whose promise settles even after the caller unmounts, as More's row does when it moves to Home.
 *
 * @returns A function taking the stage; it starts the write and returns at once.
 */
export function useSetOnboarding(): (stage: OnboardingStage) => void {
  const client = useQueryClient();
  const { mutateAsync } = useApiMutation(
    (body: OnboardingUpdate, headers) =>
      apiFetch(onboardingStageResponseSchema, "/me/onboarding", { method: "PUT", body, headers }),
    ["me"],
    { serial: "onboarding" },
  );
  const demo = useDemoMode();
  return useCallback(
    (stage: OnboardingStage) => {
      // Before the write, whose held stage re-renders the readers of the memory.
      if (demo) writeDemoOnboarding(demoMemoryFor(stage));
      void startOnboardingWrite(client, stage, mutateAsync);
    },
    [client, mutateAsync, demo],
  );
}

/** Whether the welcome asked the Getting started card to take the focus when it next mounts. */
let cardFocusRequested = false;

/**
 * Asks the Getting started card to take the focus when it mounts: Get started, or closing the welcome, leaves the
 * person on the card's heading, which doesn't exist yet when the welcome closes.
 *
 * Side effects: sets the one-shot request {@link takeCardFocus} reads.
 */
export function requestCardFocus(): void {
  cardFocusRequested = true;
}

/**
 * Takes the welcome's request for the focus, once: the card calls it as it mounts, so a later visit to Home leaves
 * the focus where it is.
 *
 * Side effects: clears the request.
 *
 * @returns True if the card should take the focus now.
 */
export function takeCardFocus(): boolean {
  const requested = cardFocusRequested;
  cardFocusRequested = false;
  return requested;
}
