// write-failures.ts: why one of the Chores screen's online writes failed, as the key of the words it's shown in: a
// routine's save, and an adult's approval of a completion.

import { ApiError } from "@app/shared";

/** Why a routine's save failed, a key under `app.chores.routineEditor.failures`. */
export type RoutineSaveFailure =
  "unknown_member" | "invalid_window" | "unknown_photo" | "invalid" | "unavailable";

/** The codes a routine's save is refused with that the editor words itself. */
const ROUTINE_CODES = ["unknown_member", "invalid_window", "unknown_photo"] as const;

/**
 * Why a routine's save failed. A step picture `pictureFor` refuses (`unknown_photo`: gone from the library, hidden, or
 * not ready) once read as "check the connection", though every retry failed the same way; any refusal the editor has
 * no words of its own for is the routine's (`invalid`), and only a 5xx or no answer at all is the connection's.
 *
 * @param error - What the write rejected with.
 * @returns The message's key.
 */
export function routineSaveFailure(error: unknown): RoutineSaveFailure {
  if (!(error instanceof ApiError)) return "unavailable";
  const { code } = error.problem;
  const known = ROUTINE_CODES.find((entry) => entry === code);
  if (known !== undefined) return known;
  return error.status >= 400 && error.status < 500 ? "invalid" : "unavailable";
}

/** Why an approval failed, a key under `app.chores.approvals.failures`. */
export type ApprovalFailure = "gone" | "forbidden" | "invalid" | "unavailable";

/**
 * Why approving a completion failed. The server answers 404 when there's nothing waiting to approve any more (sent
 * back, undone, or its chore deleted meanwhile) and 403 when no adult's PIN is in force; an approval made twice, or
 * with points off, succeeds, so neither is a refusal here.
 *
 * @param error - What the write rejected with.
 * @returns The message's key: the completion gone, not allowed, any other refusal, or the connection.
 */
export function approvalFailure(error: unknown): ApprovalFailure {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.status === 404) return "gone";
  if (error.status === 403) return "forbidden";
  return error.status >= 400 && error.status < 500 ? "invalid" : "unavailable";
}
