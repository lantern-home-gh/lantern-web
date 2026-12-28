// routine-draft.ts: a routine as its form holds it while it's being written: a new one's starting values, a stored one
// read in, a step added or moved, what has to be right before it can be saved, and the API's bodies for saving it.

import {
  EVERY_DAY,
  newUuidv7,
  type NewRoutine,
  type Routine,
  type RoutineUpdate,
} from "@app/shared";

/** The most steps a routine has, as the API allows. */
export const MAX_STEPS = 30;

/** The most stars a routine earns, as the API allows. */
export const MAX_ROUTINE_POINTS = 1000;

/** A step being written: a stored one keeps its id, and every one has a key of its own for the list. */
export interface StepDraft {
  readonly key: string;
  readonly id?: string;
  readonly title: string;
  readonly emoji: string | null;
  /** Its picture (PHO-1), kept through an edit; null for none. */
  readonly photoId: string | null;
  /** The picture's thumbnail, for the form to show; never sent. */
  readonly photoUrl?: string | null;
}

/** A routine being written. */
export interface RoutineDraft {
  /** Whose it is; empty until picked. */
  readonly memberId: string;
  readonly name: string;
  /** "HH:MM", as the time fields hold it, or empty. */
  readonly windowStart: string;
  readonly windowEnd: string;
  /** Temporal's weekdays (Monday is 1). */
  readonly days: readonly number[];
  readonly points: number;
  /** In order; a row with no title is left out when it's saved. */
  readonly steps: readonly StepDraft[];
  /** Off pauses it; offered for a stored routine, and a new one is always active. */
  readonly active: boolean;
}

/** A field the check before saving found wrong. */
export type RoutineDraftError = "member" | "name" | "window" | "days" | "steps";

/**
 * A new step, blank.
 *
 * @returns The step, with a key of its own.
 */
export function newStep(): StepDraft {
  return { key: newUuidv7(), title: "", emoji: null, photoId: null };
}

/**
 * A new routine's draft: every day, 7 to 8, for a star, with one blank step.
 *
 * @param memberId - Whose it is, if known.
 * @returns The draft.
 */
export function emptyRoutineDraft(memberId = ""): RoutineDraft {
  return {
    memberId,
    name: "",
    windowStart: "07:00",
    windowEnd: "08:00",
    days: [...EVERY_DAY],
    points: 1,
    steps: [newStep()],
    active: true,
  };
}

/**
 * What's wrong with a draft before it can be saved: the server checks the rest.
 *
 * @param draft - The draft.
 * @returns The first wrong field, or null.
 */
export function routineDraftError(draft: RoutineDraft): RoutineDraftError | null {
  if (draft.memberId === "") return "member";
  if (draft.name.trim() === "") return "name";
  // "HH:MM" text sorts as the times do.
  if (draft.windowStart === "" || draft.windowEnd === "" || draft.windowStart >= draft.windowEnd) {
    return "window";
  }
  if (draft.days.length === 0) return "days";
  if (!draft.steps.some((step) => step.title.trim() !== "")) return "steps";
  return null;
}

/**
 * The steps with one moved a place up or down.
 *
 * @param steps - The steps.
 * @param index - The one to move.
 * @param by - -1 for up, 1 for down.
 * @returns The steps; the same at either end.
 */
export function moveStep(
  steps: readonly StepDraft[],
  index: number,
  by: -1 | 1,
): readonly StepDraft[] {
  const to = index + by;
  const moving = steps[index];
  const other = steps[to];
  if (moving === undefined || other === undefined) return steps;
  const moved = [...steps];
  moved[index] = other;
  moved[to] = moving;
  return moved;
}

/**
 * A stored routine as its form holds it; each step keeps its id, its key too.
 *
 * @param routine - The routine.
 * @returns The draft.
 */
export function routineDraftOf(routine: Routine): RoutineDraft {
  return {
    memberId: routine.memberId,
    name: routine.name,
    windowStart: routine.windowStart,
    windowEnd: routine.windowEnd,
    days: routine.days,
    points: routine.points,
    steps: routine.steps.map((step) => ({
      key: step.id,
      id: step.id,
      title: step.title,
      emoji: step.emoji,
      photoId: step.photoId ?? null,
      photoUrl: step.photoUrl ?? null,
    })),
    active: routine.active,
  };
}

/**
 * The steps as the API takes them: in order, titled ones only, a stored step with its id.
 *
 * @param draft - The draft.
 * @returns The steps.
 */
function stepsOf(draft: RoutineDraft): NewRoutine["steps"] {
  return draft.steps
    .filter((step) => step.title.trim() !== "")
    .map((step) => ({
      ...(step.id === undefined ? {} : { id: step.id }),
      title: step.title.trim(),
      emoji: step.emoji,
      photoId: step.photoId,
    }));
}

/**
 * Everything a draft says, as the API takes it.
 *
 * @param draft - The draft, checked.
 * @returns The fields.
 */
function fieldsOf(draft: RoutineDraft): Omit<NewRoutine, "id"> {
  return {
    memberId: draft.memberId,
    name: draft.name.trim(),
    windowStart: draft.windowStart,
    windowEnd: draft.windowEnd,
    days: [...draft.days].sort((a, b) => a - b),
    points: draft.points,
    steps: stepsOf(draft),
  };
}

/**
 * A new routine's body.
 *
 * @param draft - The draft, checked.
 * @param id - The routine's id, minted in the browser, so a retried save makes one routine.
 * @returns The body.
 */
export function newRoutineBody(draft: RoutineDraft, id: string): NewRoutine {
  return { id, ...fieldsOf(draft) };
}

/**
 * A stored routine's change: only the fields the draft changed, Active among them, the steps as the whole list when any
 * of them did.
 *
 * @param routine - The routine as the editor opened it, not as it is now, so a field changed elsewhere since isn't
 *   sent back.
 * @param draft - The draft, checked.
 * @returns The change, or null when nothing changed.
 */
export function routineUpdateOf(routine: Routine, draft: RoutineDraft): RoutineUpdate | null {
  const next = { ...fieldsOf(draft), active: draft.active };
  const stored: Record<keyof typeof next, unknown> = {
    memberId: routine.memberId,
    name: routine.name,
    windowStart: routine.windowStart,
    windowEnd: routine.windowEnd,
    days: routine.days,
    points: routine.points,
    steps: routine.steps.map((step) => ({
      id: step.id,
      title: step.title,
      emoji: step.emoji,
      photoId: step.photoId ?? null,
    })),
    active: routine.active,
  };
  // Compared as JSON, which holds the lists in order.
  const changed = Object.entries(next).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(stored[key as keyof typeof next]),
  );
  return changed.length === 0 ? null : Object.fromEntries(changed);
}
