// mutations.ts: the writes Countdowns make through /api/v1/countdowns, each once per attempt.

import {
  apiFetch,
  countdownSchema,
  type Countdown,
  type CountdownUpdateBody,
  type NewCountdownBody,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Adds a countdown (`POST /countdowns`).
 *
 * @returns The mutation; its input is the body.
 */
export function useCreateCountdown() {
  return useApiMutation(
    (body: NewCountdownBody, headers): Promise<Countdown> =>
      apiFetch(countdownSchema, "/countdowns", { method: "POST", body, headers }),
    ["countdown"],
  );
}

/**
 * Changes a countdown (`PATCH /countdowns/:id`).
 *
 * @returns The mutation; its input is the id and the PATCH body.
 */
export function useUpdateCountdown() {
  return useApiMutation(
    ({ id, body }: { id: string; body: CountdownUpdateBody }, headers): Promise<Countdown> =>
      apiFetch(countdownSchema, `/countdowns/${id}`, { method: "PATCH", body, headers }),
    ["countdown"],
  );
}

/**
 * Removes a countdown (`DELETE /countdowns/:id`).
 *
 * @returns The mutation; its input is the id.
 */
export function useDeleteCountdown() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/countdowns/${id}`, { method: "DELETE", headers }),
    ["countdown"],
  );
}
