// offline-writes.ts: the queue of writes that wait for the server (SPEC Section 4.5), shared by every module whose
// writes queue: one scope, the retry rules, the owner check, and the hooks the screens call.

// Each module registers its own writes (offline-writes-events.ts; docs/decisions/191-offline-writes.md,
// 219-offline-retries.md).
"use client";

import {
  useMutationState,
  useQueryClient,
  type Mutation,
  type MutationKey,
  type QueryClient,
} from "@tanstack/react-query";
import { ApiError, IDEMPOTENCY_KEY_HEADER, newIdempotencyKey } from "@app/shared";
import { createContext, useContext, useState } from "react";
import * as z from "zod";
import { SIGNING_IN, readCacheOwner } from "./offline-cache";

/** The one scope every queued write shares: TanStack runs mutations in a scope one at a time, in order. */
export const OFFLINE_SCOPE = { id: "offline-writes" };

/** What every queued write's variables carry besides its own input. */
export interface Queued {
  /** Made once when the write is first made, and sent on every attempt and replay (SPEC Section 4.5). */
  readonly idempotencyKey: string;
  /**
   * Whose write it is, `user:<id>` or `device:<id>`: it is sent only while the offline cache still belongs to them.
   * Writes queued before #219 have none, and count as the current owner's.
   */
  readonly owner?: string;
  /** What the write was about, for the notice if the server refuses it, such as an event's or an item's title. */
  readonly label?: string;
}

/** The input a screen gives a queued write: the key and owner are added for it. */
export type QueuedInput<Input> = Input & Partial<Queued>;

/**
 * A queued write that belongs to someone other than the cache's current owner: someone else signed in on this
 * browser, or signed out, since it was made. It is never sent, so it can't land under the wrong session, and it is
 * dropped without a notice, which would show the other person what was queued.
 */
export class ForeignWriteError extends Error {
  constructor() {
    super("This change was made by someone else on this browser.");
    this.name = "ForeignWriteError";
  }
}

/**
 * Someone is signing in on this browser and the cache's new owner isn't known yet: the write waits, retried like a
 * network failure, and is then sent or dropped as the new owner decides.
 */
export class OwnerPendingError extends Error {
  constructor() {
    super("Waiting for a sign-in on this browser to finish.");
    this.name = "OwnerPendingError";
  }
}

/** How many times a write is retried after the server failed on it: about 10 minutes at 4 seconds apart. */
export const SERVER_RETRIES = 150;

/** How long one attempt may take before it is abandoned and retried, so a hung request can't hold up the queue. */
export const ATTEMPT_TIMEOUT_MS = 30_000;

/**
 * Whether the server failed on a write in a way a later attempt can get past: a 5xx, a transaction that lost a race
 * (409 `retry`), or the same key still being processed by an earlier attempt (422 `idempotency_pending`).
 *
 * @param error - An answer from the server.
 * @returns True for those.
 */
function isTransient(error: ApiError): boolean {
  const { status, code } = error.problem;
  return (
    status >= 500 ||
    (status === 409 && code === "retry") ||
    (status === 422 && code === "idempotency_pending")
  );
}

/**
 * Whether to try a queued write again. Without an answer from the server (a network failure, an attempt that ran out
 * of time, or a sign-in still under way on this browser), always: once the change stream says the server is out of reach, the online manager pauses the write
 * instead (`connectivity.ts`), and until it notices, which can take a few seconds after a reload, a limit would lose
 * writes. A 401 also retries for good: the session ended, and the write waits for the same person to sign in again
 * (`keepCacheOnSignIn`). A transient failure retries for about 10 minutes; any other answer is final.
 *
 * @param count - Failures before this one.
 * @param error - This one.
 * @returns Whether to try again.
 */
export function shouldRetry(count: number, error: unknown): boolean {
  if (error instanceof ForeignWriteError) return false;
  // An answer that didn't read as its schema says (a server newer than this bundle, say) won't read next time either;
  // retried without limit, it held every write queued behind it in the one scope, unseen (#1351).
  if (unreadableAnswer(error)) return false;
  if (!(error instanceof ApiError)) return true;
  if (error.problem.status === 401) return true;
  return isTransient(error) && count < SERVER_RETRIES;
}

/**
 * Whether a write the queue gave up on was refused by the server, which gets a notice: the record was deleted or
 * changed in between, a permission changed, the server kept failing, or its answer couldn't be read. A foreign write
 * gave up silently.
 *
 * @param error - What the write failed with, finally.
 * @returns True for an answer from the server.
 */
export function isRefused(error: unknown): boolean {
  return (error instanceof ApiError && error.problem.status !== 401) || unreadableAnswer(error);
}

/**
 * Whether a write failed on an answer it couldn't read: a body that failed its schema, or wasn't JSON.
 *
 * @param error - What the write failed with.
 * @returns True for a ZodError or a SyntaxError.
 */
function unreadableAnswer(error: unknown): boolean {
  return error instanceof z.ZodError || error instanceof SyntaxError;
}

/**
 * The wait before retrying: from half a second, doubling, but never over 4 seconds, so a write between tries when
 * the server comes back reaches it within 4 seconds even if it never paused (SPEC Section 6.3's 5).
 *
 * @param count - Failures so far.
 * @returns Milliseconds.
 */
export function retryDelay(count: number): number {
  return Math.min(500 * 2 ** count, 4000);
}

/** The options every queued write's defaults share. */
export const QUEUED_DEFAULTS = { scope: OFFLINE_SCOPE, retry: shouldRetry, retryDelay } as const;

/**
 * Sends one attempt of a queued write, if it is still the cache owner's. Every queued write's `mutationFn` goes
 * through here.
 *
 * SECURITY: the owner is checked here, as each attempt is sent, and not when the screens mount: the persister and
 * TanStack's `mount()` resume restored writes before the shell has claimed the cache, so a check there would come too
 * late for a write queued by the last person on this browser. Comparing with the cache's owner covers both the next
 * person signing in on this browser and someone signing in or out in another tab.
 *
 * @param variables - The write's variables.
 * @param send - The request, given the Idempotency-Key header and a signal that aborts it after 30 seconds.
 * @returns What the request returns.
 * @throws ForeignWriteError when the write belongs to someone else; OwnerPendingError while someone signs in, which is
 *   retried; otherwise whatever the request throws.
 */
export async function sendQueued<Result>(
  variables: Queued,
  send: (request: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Result>,
): Promise<Result> {
  const owner = readCacheOwner();
  if (owner === SIGNING_IN) throw new OwnerPendingError();
  if (variables.owner !== undefined && variables.owner !== owner) throw new ForeignWriteError();
  return send({
    headers: { [IDEMPOTENCY_KEY_HEADER]: variables.idempotencyKey },
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
}

/**
 * What a queued write was about, for its notice: its label, or else the event title its body or input carries.
 *
 * @param variables - The write's variables.
 * @returns The title, or undefined when it has none.
 */
export function writeLabel(variables: unknown): string | undefined {
  const known = variables as { label?: string; title?: string; body?: { title?: string } } | null;
  return known?.label ?? known?.body?.title ?? known?.title;
}

/** What `isOfflineWrite` reads of a mutation: any mutation will do. */
interface WithKey {
  readonly options: { readonly mutationKey?: MutationKey };
}

/**
 * Whether a mutation is one of the queued writes: its key starts with `offline-write`.
 *
 * @param mutation - The mutation.
 * @returns True for a queued write.
 */
export function isOfflineWrite(mutation: WithKey): boolean {
  return mutation.options.mutationKey?.[0] === "offline-write";
}

/**
 * Runs a queued write: at once while the server can be reached, otherwise later, in order, even after a reload.
 *
 * @param client - The query client.
 * @param key - Which write.
 * @param variables - Its input, with the Idempotency-Key minted now and the owner stamped.
 * @returns `saved` once the server has it, `queued` once it waits for the server.
 * @throws ApiError when the server answers with an error that is final; ForeignWriteError for someone else's write.
 *   A network failure never throws: the write retries until it reaches the server, or waits paused while the server
 *   is out of reach.
 */
export function runOfflineWrite(
  client: QueryClient,
  key: MutationKey,
  variables: Queued & Readonly<Record<string, unknown>>,
): Promise<"saved" | "queued"> {
  const cache = client.getMutationCache();
  const mutation = cache.build(client, { mutationKey: key });
  return new Promise((resolve, reject) => {
    // Paused means it waits for the server; the caller can move on, and the queue finishes the job.
    const unsubscribe = cache.subscribe((event) => {
      if (event.mutation !== mutation || !mutation.state.isPaused) return;
      unsubscribe();
      resolve("queued");
    });
    mutation.execute(variables).then(
      () => {
        unsubscribe();
        resolve("saved");
      },
      (error: unknown) => {
        unsubscribe();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Who the screens' queued writes belong to: `user:<id>` in the app, `device:<id>` on a display. */
const OfflineOwnerContext = createContext<string | undefined>(undefined);

/** Provides the owner the queued writes made below it are stamped with; the app's and the display's shells set it. */
export const OfflineOwner = OfflineOwnerContext.Provider;

/**
 * A queued write for a screen, shaped like a TanStack mutation so the screens call it the same way. It mints the
 * Idempotency-Key and stamps the owner from {@link OfflineOwner}.
 *
 * @param key - Which write, from a module's write keys, such as `EVENT_WRITES.createEvent`.
 * @returns `mutateAsync`, which resolves once the write is saved or queued, and whether one is under way.
 */
export function useOfflineWrite<Input extends object>(
  key: MutationKey,
): {
  mutateAsync: (input: QueuedInput<Input>) => Promise<"saved" | "queued">;
  isPending: boolean;
} {
  const client = useQueryClient();
  const owner = useContext(OfflineOwnerContext);
  const [busy, setBusy] = useState(0);
  const mutateAsync = async (input: QueuedInput<Input>): Promise<"saved" | "queued"> => {
    setBusy((count) => count + 1);
    try {
      return await runOfflineWrite(client, key, {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
        ...(owner === undefined ? {} : { owner }),
      });
    } finally {
      setBusy((count) => count - 1);
    }
  };
  return { mutateAsync, isPending: busy > 0 };
}

/** A queued write still waiting for the server, as {@link usePendingWrites} lists it. */
export interface PendingWrite<Variables> {
  readonly key: MutationKey;
  readonly variables: Variables;
}

/**
 * Whether a mutation is a queued write still under way: running, retrying, or paused, restored ones included.
 *
 * @param mutation - The mutation.
 * @param entity - Only writes to this entity (the key's second part), or all.
 * @returns True if it is under way.
 */
function isUnderWay(mutation: Mutation, entity?: string): boolean {
  return (
    isOfflineWrite(mutation) &&
    mutation.state.status === "pending" &&
    (entity === undefined || mutation.options.mutationKey?.[1] === entity)
  );
}

/**
 * Whether a queued write is waiting for the server rather than just being sent: paused, or failed at least once. A
 * write that is merely in flight doesn't count, or every save would flash the badge.
 *
 * @param mutation - The mutation.
 * @returns True if it waits.
 */
function isWaiting(mutation: Mutation): boolean {
  return isUnderWay(mutation) && (mutation.state.isPaused || mutation.state.failureCount > 0);
}

/**
 * A queued write as {@link usePendingWrites} lists it.
 *
 * @param mutation - The mutation.
 * @returns Its key and variables.
 */
function toPendingWrite<Variables>(mutation: Mutation): PendingWrite<Variables> {
  return {
    key: mutation.options.mutationKey ?? [],
    variables: mutation.state.variables as Variables,
  };
}

/**
 * The queued writes still under way, in queue order, outside React.
 *
 * @param client - The query client.
 * @param entity - Only writes to this entity, such as `event`; all of them without it.
 * @returns Each write's key and variables.
 */
export function listPendingWrites<Variables>(
  client: QueryClient,
  entity?: string,
): PendingWrite<Variables>[] {
  return client
    .getMutationCache()
    .findAll({ predicate: (mutation) => isUnderWay(mutation, entity) })
    .map((mutation) => toPendingWrite<Variables>(mutation));
}

/**
 * The queued writes still under way, in queue order, writes restored after a reload included: for a screen to show
 * its own changes before the server has them. The same list as {@link listPendingWrites}, kept current.
 *
 * @param entity - Only writes to this entity, such as `event`; all of them without it.
 * @returns Each write's key and variables.
 */
export function usePendingWrites<Variables>(entity?: string): PendingWrite<Variables>[] {
  return useMutationState({
    filters: { predicate: (mutation) => isUnderWay(mutation, entity) },
    select: (mutation) => toPendingWrite<Variables>(mutation),
  });
}

/**
 * How the queue stands, for the offline badge and sign-out: how many writes wait for the server, and whether they
 * wait for a sign-in (the last attempt of one was answered 401).
 *
 * @returns The count, and whether to ask for a sign-in.
 */
export function useWriteQueue(): { readonly waiting: number; readonly signIn: boolean } {
  const reasons = useMutationState({
    filters: { predicate: (mutation) => isWaiting(mutation) },
    select: (mutation) => mutation.state.failureReason,
  });
  return {
    waiting: reasons.length,
    signIn: reasons.some((reason) => reason instanceof ApiError && reason.problem.status === 401),
  };
}
