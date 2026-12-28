// chore-draft.ts: a chore as its form holds it while it's being written: a new one's starting values, a stored one
// read in, what has to be right before it can be saved, and the API's bodies for saving it.

import {
  Temporal,
  scheduleFromRule,
  scheduleToRule,
  type Chore,
  type ChoreUpdate,
  type NewChore,
  type ScheduleForm,
} from "@app/shared";

/** The most due times a chore has in a day, as the API allows. */
export const MAX_DUE_TIMES = 12;

/** The most stars a chore earns, as the API allows. */
export const MAX_POINTS = 1000;

/** A chore being written. */
export interface ChoreDraft {
  readonly title: string;
  readonly emoji: string | null;
  /** In the order picked, which is the order turns go in; none for anyone's. */
  readonly assigneeIds: readonly string[];
  /** Whether two or more assignees take turns, rather than each doing their own. */
  readonly takeTurns: boolean;
  /** The first day it can fall on, as the date field holds it (`2031-03-12`, or empty). */
  readonly startsOn: string;
  /** Its schedule; null for a stored rule the picker doesn't offer, kept as it is until another is picked. */
  readonly schedule: ScheduleForm | null;
  /** "HH:MM", in order; none for one untimed occurrence a day. */
  readonly dueTimes: readonly string[];
  readonly points: number;
  readonly requiresApproval: boolean;
  readonly missedPolicy: Chore["missedPolicy"];
  readonly showOnDisplay: boolean;
  /** Off pauses it; offered for a stored chore, and a new one is always active. */
  readonly active: boolean;
}

/** A field the check before saving found wrong. */
export type ChoreDraftError = "title" | "startsOn";

/**
 * A new chore's draft: every day from today, anyone's, untimed, for a star, let go if missed, and on the displays.
 *
 * @param today - Today, in the household's zone.
 * @returns The draft.
 */
export function emptyChoreDraft(today: Temporal.PlainDate): ChoreDraft {
  return {
    title: "",
    emoji: null,
    assigneeIds: [],
    takeTurns: false,
    startsOn: today.toString(),
    schedule: { kind: "daily", every: 1 },
    dueTimes: [],
    points: 1,
    requiresApproval: false,
    missedPolicy: "expire",
    showOnDisplay: true,
    active: true,
  };
}

/**
 * The draft's first day.
 *
 * @param draft - The draft.
 * @returns The day, or null while the field holds no date.
 */
export function draftStart(draft: ChoreDraft): Temporal.PlainDate | null {
  try {
    return Temporal.PlainDate.from(draft.startsOn);
  } catch {
    return null;
  }
}

/**
 * What's wrong with a draft before it can be saved: the server checks the rest.
 *
 * @param draft - The draft.
 * @returns The first wrong field, or null.
 */
export function choreDraftError(draft: ChoreDraft): ChoreDraftError | null {
  if (draft.title.trim() === "") return "title";
  if (draftStart(draft) === null) return "startsOn";
  return null;
}

/**
 * The due times with one more, in order, each once, up to the limit.
 *
 * @param times - The times so far.
 * @param time - "HH:MM".
 * @returns The times.
 */
export function withDueTime(times: readonly string[], time: string): readonly string[] {
  if (times.includes(time) || times.length >= MAX_DUE_TIMES) return times;
  return [...times, time].sort();
}

/**
 * A stored chore as its form holds it.
 *
 * @param chore - The chore.
 * @returns The draft; its schedule is null for a rule the picker doesn't offer.
 */
export function choreDraftOf(chore: Chore): ChoreDraft {
  return {
    title: chore.title,
    emoji: chore.emoji,
    assigneeIds: chore.assigneeIds,
    takeTurns: chore.rotation === "round_robin",
    startsOn: chore.startsOn.toString(),
    schedule: scheduleFromRule(chore.rrule, chore.startsOn),
    dueTimes: chore.dueTimes,
    points: chore.points,
    requiresApproval: chore.requiresApproval,
    missedPolicy: chore.missedPolicy,
    showOnDisplay: chore.showOnDisplay,
    active: chore.active,
  };
}

/**
 * Whether saving a draft restarts a stored chore's turns: the server starts them again from today when the assignees
 * or their order change, or turns are switched on, so an owed turn from before is dropped (CHR-1).
 *
 * @param chore - The chore as the editor opened it, or null for a new one, whose turns start on its first day.
 * @param draft - The draft.
 * @returns True while the draft takes turns and saving it would start them again.
 */
export function restartsTurns(chore: Chore | null, draft: ChoreDraft): boolean {
  if (chore === null || rotationOf(draft) !== "round_robin") return false;
  return (
    chore.rotation !== "round_robin" ||
    JSON.stringify(chore.assigneeIds) !== JSON.stringify(draft.assigneeIds)
  );
}

/**
 * The rotation a draft saves: turns are taken only by two or more.
 *
 * @param draft - The draft.
 * @returns The rotation.
 */
function rotationOf(draft: ChoreDraft): Chore["rotation"] {
  return draft.takeTurns && draft.assigneeIds.length > 1 ? "round_robin" : "none";
}

/**
 * Everything a draft says, as the API takes it.
 *
 * @param draft - The draft, checked.
 * @param rrule - Its rule.
 * @returns The fields. Turns are taken only by two or more.
 * @throws RangeError for a first day that isn't a date: check the draft first.
 */
function fieldsOf(draft: ChoreDraft, rrule: string | null): Omit<NewChore, "id"> {
  return {
    title: draft.title.trim(),
    emoji: draft.emoji,
    rrule,
    startsOn: Temporal.PlainDate.from(draft.startsOn),
    dueTimes: [...draft.dueTimes],
    points: draft.points,
    requiresApproval: draft.requiresApproval,
    showOnDisplay: draft.showOnDisplay,
    rotation: rotationOf(draft),
    assigneeIds: [...draft.assigneeIds],
    missedPolicy: draft.missedPolicy,
  };
}

/**
 * A new chore's body.
 *
 * @param draft - The draft, checked.
 * @param id - The chore's id, minted in the browser, so a retried save makes one chore.
 * @returns The body.
 * @throws RangeError for a first day that isn't a date.
 */
export function newChoreBody(draft: ChoreDraft, id: string): NewChore {
  return {
    id,
    ...fieldsOf(draft, draft.schedule === null ? null : scheduleToRule(draft.schedule)),
  };
}

/**
 * A stored chore's change: only the fields the draft changed, Active among them. A schedule the picker shows as it was
 * is sent as unchanged, though the picker would spell its rule another way.
 *
 * @param chore - The chore as the editor opened it, not as it is now, so a field changed elsewhere since isn't
 *   sent back.
 * @param draft - The draft, checked.
 * @returns The change, or null when nothing changed.
 * @throws RangeError for a first day that isn't a date.
 */
export function choreUpdateOf(chore: Chore, draft: ChoreDraft): ChoreUpdate | null {
  const asWas =
    JSON.stringify(draft.schedule) ===
    JSON.stringify(scheduleFromRule(chore.rrule, chore.startsOn));
  const rule = draft.schedule === null || asWas ? chore.rrule : scheduleToRule(draft.schedule);
  const next = { ...fieldsOf(draft, rule), active: draft.active };
  // Compared as JSON, which holds the dates as text and the lists in order.
  const changed = Object.entries(next).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(chore[key as keyof Chore]),
  );
  return changed.length === 0 ? null : Object.fromEntries(changed);
}
