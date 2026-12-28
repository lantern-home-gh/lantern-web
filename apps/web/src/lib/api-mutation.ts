// api-mutation.ts: how screens define a write that doesn't queue offline (SPEC Section 4.5).

// A TanStack mutation whose request carries an Idempotency-Key made once per `mutate` call and sent again on every
// retry, so a double tap or a retry after a dropped connection applies the write once. Event writes queue offline
// instead (offline-writes.ts); these fail at once without the server, and the screen says so.

"use client";

import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query";
import { IDEMPOTENCY_KEY_HEADER, newIdempotencyKey } from "@app/shared";
import { requestRefresh } from "./change-stream";
import type { QueryEntity } from "./query-keys";

/**
 * The keys of mutations in flight, by their variables. TanStack passes the same variables object to every retry of
 * one `mutate` call, so the object is the identity of the attempt; a new call with equal variables is a new attempt.
 * Queued writes carry their key in their variables instead, where it survives a reload (offline-writes.ts).
 */
const keys = new WeakMap<object, string>();

/**
 * The key for one attempt.
 *
 * @param variables - The mutation's variables; the same object on every retry.
 * @returns A key, the same one for the same object.
 */
export function idempotencyKeyFor(variables: object): string {
  let key = keys.get(variables);
  if (key === undefined) {
    key = newIdempotencyKey();
    keys.set(variables, key);
  }
  return key;
}

/**
 * The request headers for an attempt.
 *
 * @param variables - The mutation's variables.
 * @returns The Idempotency-Key header.
 */
export function idempotencyHeaders(variables: object): Record<string, string> {
  return { [IDEMPOTENCY_KEY_HEADER]: idempotencyKeyFor(variables) };
}

/** How {@link useApiMutation} runs a write, beyond its request and what it refreshes. */
export interface ApiMutationOptions {
  /**
   * A name for writes that must reach the server in the order they were made, such as a change and the Undo straight
   * after it. Writes sharing it run one at a time, so the server can't apply them out of order, and only the last one
   * waiting refreshes the entities: an earlier one's refetch could otherwise land after a later one's optimistic change
   * and before its request, and put back the state the later write is replacing.
   */
  readonly serial?: string;
}

/**
 * The TanStack options behind {@link useApiMutation}, apart so the series' order can be tested without React.
 *
 * @param client - The query client whose queries refresh.
 * @param run - The request; `headers` carries the key and goes to `apiFetch`.
 * @param invalidates - The change entities whose queries refetch on success, with the change stream's refreshes
 *   asked for meanwhile (`requestRefresh`).
 * @param options - How the write runs; see {@link ApiMutationOptions}.
 * @returns The mutation's options.
 */
export function apiMutationOptions<Input extends object, Output>(
  client: QueryClient,
  run: (input: Input, headers: Record<string, string>) => Promise<Output>,
  invalidates: readonly QueryEntity[],
  options: ApiMutationOptions = {},
): UseMutationOptions<Output, Error, Input> {
  const seriesKey = options.serial === undefined ? undefined : ["api-mutation", options.serial];
  return {
    mutationFn: (input: Input) => run(input, idempotencyHeaders(input)),
    // Not paused while the server is out of reach, as queued writes are: these can't replay after a reload, so they
    // fail now and the screen offers to try again.
    networkMode: "always",
    // TanStack runs the mutations of one scope one at a time, in the order they were made; the key finds them.
    ...(seriesKey === undefined
      ? {}
      : { mutationKey: seriesKey, scope: { id: seriesKey.join(":") } }),
    onSuccess: () => {
      // A write still counts as pending during its own onSuccess, so more than one means a later write of the series
      // is waiting; its own success refreshes, once the server has it.
      if (seriesKey !== undefined && client.isMutating({ mutationKey: seriesKey }) > 1) {
        return Promise.resolve();
      }
      // In the change stream's batch, so the write's own notice doesn't refetch the same queries again (#1402).
      return requestRefresh(
        client,
        invalidates.map((entity) => [entity]),
      );
    },
  };
}

/**
 * A mutation that sends an Idempotency-Key and invalidates the given entities' queries when it succeeds.
 *
 * @param run - The request; `headers` carries the key and goes to `apiFetch`.
 * @param invalidates - The change entities whose queries refetch on success.
 * @param options - How the write runs: `serial` puts it in a series run in order (see {@link ApiMutationOptions}).
 * @returns The mutation; its variables must be an object (the key hangs off it).
 */
export function useApiMutation<Input extends object, Output>(
  run: (input: Input, headers: Record<string, string>) => Promise<Output>,
  invalidates: readonly QueryEntity[],
  options?: ApiMutationOptions,
): UseMutationResult<Output, Error, Input> {
  const client = useQueryClient();
  return useMutation(apiMutationOptions(client, run, invalidates, options));
}
