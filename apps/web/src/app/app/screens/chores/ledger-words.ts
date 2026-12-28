// ledger-words.ts: a points entry's reason in words on the Points page: what it was for, found by its reference among
// the chores, habits, routines, and reward requests already read, or else its kind.

import type { PointEntry } from "@app/shared";

/** The `app.chores.points` messages the words are made of. */
export type LedgerMessage =
  "aChore" | "undone" | "bonus" | "penalty" | `reasons.${PointEntry["reason"]}`;

/** A translator for those messages: next-intl's, for `app.chores.points`. */
export type LedgerTranslator = (key: LedgerMessage, values?: Record<string, string>) => string;

/** What entries can be named by: the household's records as the page has them cached, deleted ones missing. */
export interface LedgerNames {
  readonly chores: readonly { readonly id: string; readonly title: string }[];
  readonly habits: readonly { readonly id: string; readonly title: string }[];
  readonly routines: readonly { readonly id: string; readonly name: string }[];
  /** Reward requests, each with its reward as it is now, deleted ones too. */
  readonly redemptions: readonly {
    readonly id: string;
    readonly reward: { readonly title: string };
  }[];
}

/**
 * The record a reference names. A chore's, a habit's, and a routine's references are `<id>/<occurrence or day>`; a
 * redemption's is the request's own id.
 *
 * @param refId - The entry's reference.
 * @returns The record's id: what comes before the first slash.
 */
function recordOf(refId: string | null): string | undefined {
  return refId?.split("/")[0];
}

/**
 * What an entry was for: a chore, habit, or routine by its title, a reward by the one asked for, a to-do by the text
 * its entry kept, or else its kind, as for one deleted since.
 *
 * @param entry - The entry.
 * @param names - The records to name it by.
 * @param t - The page's messages.
 * @returns The words.
 */
export function entryTitle(entry: PointEntry, names: LedgerNames, t: LedgerTranslator): string {
  const id = recordOf(entry.refId);
  switch (entry.refType) {
    case "todo":
      return entry.note ?? t("reasons.todo");
    case "habit_log":
      return names.habits.find((habit) => habit.id === id)?.title ?? t("reasons.habit");
    case "routine_run":
      return names.routines.find((routine) => routine.id === id)?.name ?? t("reasons.routine");
    case "redemption":
      return (
        names.redemptions.find((request) => request.id === id)?.reward.title ??
        t("reasons.redemption")
      );
    default: {
      const choreId = entry.refType === "chore_occurrence" ? id : undefined;
      return names.chores.find((chore) => chore.id === choreId)?.title ?? t("aChore");
    }
  }
}

/**
 * An entry's reason in words: what it was for by its title, an undo of one, a bonus or penalty with its note, or the
 * reason.
 *
 * @param entry - The entry.
 * @param names - The records to name it by.
 * @param t - The page's messages.
 * @returns The words.
 */
export function entryReason(entry: PointEntry, names: LedgerNames, t: LedgerTranslator): string {
  switch (entry.reason) {
    case "chore":
    case "todo":
    case "habit":
    case "routine":
    case "redemption":
      return entryTitle(entry, names, t);
    case "reversal":
      return t("undone", { title: entryTitle(entry, names, t) });
    case "bonus":
      return t("bonus", { note: entry.note ?? "" });
    case "penalty":
      return t("penalty", { note: entry.note ?? "" });
    default:
      return entry.note ?? t(`reasons.${entry.reason}`);
  }
}
