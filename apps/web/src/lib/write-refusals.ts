// write-refusals.ts: the words a queued write the server refused is toasted with: whether it was made offline, and
// why it couldn't be saved, by the answer's status and code.

import { ApiError } from "@app/shared";

/** The toast's title, a key under `app.offlineWrites`: "made offline" only for a write that waited for the server. */
export type RefusalTitle = "refused" | "refusedUntitled" | "notSaved" | "notSavedUntitled";

/** Why it couldn't be saved, a key under `app.offlineWrites`. */
export type RefusalReason =
  | "serverWins"
  | "serverFailed"
  | "unreadable"
  | "forbidden"
  | "notYet"
  | "tooOld"
  | "notAssignee"
  | "memberRequired"
  | "invalid";

/** What a refusal's toast says, as message keys. */
export interface RefusalWords {
  readonly title: RefusalTitle;
  readonly reason: RefusalReason;
  /** For `invalid`, the server's own words when it gave any, shown in place of the reason's. */
  readonly detail?: string;
}

/** The codes a queued write is refused with that have words of their own (chores, routines, and habits). */
const CODE_REASONS: Readonly<Partial<Record<string, RefusalReason>>> = {
  not_yet: "notYet",
  future_date: "notYet",
  too_old: "tooOld",
  not_assignee: "notAssignee",
  member_required: "memberRequired",
};

/**
 * Why the server refused a write, from its answer. Only a 404 or a 409 means the record changed or went elsewhere
 * (`serverWins`), and a 5xx that the server kept failing (`serverFailed`); a 403 is a permission, and any other answer
 * is the write itself refused, worded by its code, else in the server's words (#1391).
 *
 * @param error - What the write finally failed with: an `ApiError`, or an answer that couldn't be read.
 * @returns The reason, and for an unknown refusal the server's detail.
 */
function refusalReason(error: unknown): Pick<RefusalWords, "reason" | "detail"> {
  if (!(error instanceof ApiError)) return { reason: "unreadable" };
  const { status, code, detail } = error.problem;
  if (status >= 500) return { reason: "serverFailed" };
  if (status === 404 || status === 409) return { reason: "serverWins" };
  if (status === 403) return { reason: "forbidden" };
  const reason = CODE_REASONS[code];
  if (reason !== undefined) return { reason };
  return detail === undefined || detail === ""
    ? { reason: "invalid" }
    : { reason: "invalid", detail };
}

/**
 * The words for a queued write's refusal.
 *
 * @param error - What the write finally failed with, one `isRefused` holds for.
 * @param options - What else the toast knows.
 * @param options.titled - Whether the write has a label to name it by.
 * @param options.queued - Whether it waited for the server (`waitedForServer`): only then was it "made offline".
 * @returns The title's and the reason's keys, and the server's detail when that is the reason.
 */
export function refusalWords(
  error: unknown,
  { titled, queued }: { readonly titled: boolean; readonly queued: boolean },
): RefusalWords {
  const title = queued
    ? titled
      ? "refused"
      : "refusedUntitled"
    : titled
      ? "notSaved"
      : "notSavedUntitled";
  return { title, ...refusalReason(error) };
}

/**
 * Whether a queued write is waiting for the server without an answer from it: paused (made offline, or restored after
 * a reload, which saves every write under way as paused), or retrying after a network failure or a timeout. A write
 * seen so even once was made offline as far as its notice goes; one answered at once, or only retried after a 5xx,
 * wasn't.
 *
 * @param state - The mutation's state.
 * @param state.status - Its status: only a write still under way waits.
 * @param state.isPaused - Whether it is paused.
 * @param state.failureReason - Its last failure, if any.
 * @returns True while it waits.
 */
export function waitedForServer(state: {
  readonly status: string;
  readonly isPaused: boolean;
  readonly failureReason: unknown;
}): boolean {
  return (
    state.status === "pending" &&
    (state.isPaused || (state.failureReason != null && !(state.failureReason instanceof ApiError)))
  );
}
