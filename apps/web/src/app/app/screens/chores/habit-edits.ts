// habit-edits.ts: the habit editor's writes, online only, as the chore and routine editors' are.

import { apiFetch, habitSchema, type HabitUpdate, type NewHabit } from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";
import { createOnce } from "@/lib/create-once";

/**
 * The editor's writes. Each refreshes the habits.
 *
 * @returns `create` (a new habit, with the id minted in the browser, a habit the server already has counting as saved
 *   and answering null, `createOnce`), `update` (a habit's changed fields), and `remove` (a soft delete).
 */
export function useHabitEdits() {
  return {
    create: useApiMutation(
      (body: NewHabit, headers) =>
        createOnce(apiFetch(habitSchema, "/habits", { method: "POST", body, headers })),
      ["habit"],
    ),
    update: useApiMutation(
      ({ id, patch }: { readonly id: string; readonly patch: HabitUpdate }, headers) =>
        apiFetch(habitSchema, `/habits/${id}`, { method: "PATCH", body: patch, headers }),
      ["habit"],
    ),
    remove: useApiMutation(
      ({ id }: { readonly id: string }, headers) =>
        apiFetch(z.undefined(), `/habits/${id}`, { method: "DELETE", headers }),
      ["habit"],
    ),
  };
}
