// chore-edits.ts: the Chores screen's online writes: a new chore or routine, a change to one, and deleting one; and an
// adult's approval of a completion. Completions, undos, and routine steps are queued writes (lib/offline-writes-chores.ts).
"use client";

import {
  apiFetch,
  choreCompletionResultSchema,
  choreSchema,
  routineSchema,
  type ChoreUpdate,
  type NewChore,
  type NewRoutine,
  type RoutineUpdate,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";
import { createOnce } from "@/lib/create-once";

/**
 * The editor's writes. Each refreshes the chores and the days on success.
 *
 * @returns `create` (a new chore, with the id minted in the browser), `update` (a chore's changed fields), `remove` (a
 *   soft delete), and `approve` (a waiting completion, whose points it credits); and for routines, `createRoutine`,
 *   `updateRoutine`, and `removeRoutine`, each refreshing the routines and the days. All are mutations. A create whose
 *   id the server already has counts as saved, and answers null (`createOnce`).
 */
export function useChoreEdits() {
  const create = useApiMutation(
    (body: NewChore, headers) =>
      createOnce(apiFetch(choreSchema, "/chores", { method: "POST", body, headers })),
    ["chore"],
  );
  const update = useApiMutation(
    ({ id, patch }: { readonly id: string; readonly patch: ChoreUpdate }, headers) =>
      apiFetch(choreSchema, `/chores/${id}`, { method: "PATCH", body: patch, headers }),
    ["chore"],
  );
  const remove = useApiMutation(
    ({ id }: { readonly id: string }, headers) =>
      apiFetch(z.undefined(), `/chores/${id}`, { method: "DELETE", headers }),
    ["chore"],
  );
  const approve = useApiMutation(
    (
      target: { readonly choreId: string; readonly key: string; readonly memberId: string },
      headers,
    ) =>
      apiFetch(
        choreCompletionResultSchema,
        `/chores/${target.choreId}/occurrences/${encodeURIComponent(target.key)}/approve`,
        { method: "POST", body: { memberId: target.memberId }, headers },
      ),
    ["chore", "points"],
  );
  const createRoutine = useApiMutation(
    (body: NewRoutine, headers) =>
      createOnce(apiFetch(routineSchema, "/routines", { method: "POST", body, headers })),
    ["routine", "chore"],
  );
  const updateRoutine = useApiMutation(
    ({ id, patch }: { readonly id: string; readonly patch: RoutineUpdate }, headers) =>
      apiFetch(routineSchema, `/routines/${id}`, { method: "PATCH", body: patch, headers }),
    ["routine", "chore"],
  );
  const removeRoutine = useApiMutation(
    ({ id }: { readonly id: string }, headers) =>
      apiFetch(z.undefined(), `/routines/${id}`, { method: "DELETE", headers }),
    ["routine", "chore"],
  );
  return { create, update, remove, approve, createRoutine, updateRoutine, removeRoutine };
}
