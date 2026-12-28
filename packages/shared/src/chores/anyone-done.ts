// anyone-done.ts: where anyone's chore counts once someone has done it: under them, on the Chores screen, Home's
// chores card, a display's Today panel, and the widgets' summary (#1188).

// The day read keeps anyone's chores in their own list (`GET /chores/occurrences`); this is only how they're laid out
// and counted, so a check or an undo still writes the occurrence as the day read gave it.

import type { ChoreOccurrenceView } from "../api/chores";

/** An occurrence as far as placing it goes: who settled it, and how. */
type Settled = Pick<ChoreOccurrenceView, "completion">;

/** A column of a day's chores: its member's. */
interface DayColumn {
  readonly memberId: string;
  readonly occurrences: readonly Settled[];
}

/** An occurrence of a column's kind, so anyone's chores are laid out as the columns' own are. */
type OccurrenceOf<Column extends DayColumn> = Column["occurrences"][number];

/** A day's chores as the screens lay them out. */
export interface PlacedChores<Column extends DayColumn> {
  /** Each member's column, with the anyone's chores they did after their own. */
  readonly columns: readonly Column[];
  /** Anyone's chores still to do, and any done that has no column to go under. */
  readonly anyone: readonly OccurrenceOf<Column>[];
  /** How many of the day's anyone's chores are done, wherever they show. */
  readonly anyoneDone: number;
  /** How many anyone's chores the day has. */
  readonly anyoneTotal: number;
}

/**
 * Moves each anyone's chore someone has done, or is waiting for approval of, into that member's column, after its own
 * chores, so it shows in their Done part and counts in their progress. A skipped one stays with anyone's, as nobody did
 * it, and so does one done by a member without a column (one who doesn't do chores, or no longer does).
 *
 * @param columns - The day's columns, one per member who does chores.
 * @param anyone - The day's anyone's chores, as the day read gave them or through the browser's offline overlay.
 * @returns The columns with what each member did, anyone's chores left to show, and anyone's done and total.
 */
export function placeAnyoneDone<Column extends DayColumn>(
  columns: readonly Column[],
  anyone: readonly OccurrenceOf<Column>[],
): PlacedChores<Column> {
  const theirs = new Map<string, OccurrenceOf<Column>[]>(
    columns.map((column) => [column.memberId, []]),
  );
  const left: OccurrenceOf<Column>[] = [];
  for (const occurrence of anyone) {
    const { completion } = occurrence;
    const did = completion !== null && completion.status !== "skipped";
    const column = did ? theirs.get(completion.memberId) : undefined;
    if (column === undefined) left.push(occurrence);
    else column.push(occurrence);
  }
  return {
    columns: columns.map((column) => {
      const done = theirs.get(column.memberId) ?? [];
      return done.length === 0
        ? column
        : { ...column, occurrences: [...column.occurrences, ...done] };
    }),
    anyone: left,
    anyoneDone: anyone.filter((occurrence) => occurrence.completion !== null).length,
    anyoneTotal: anyone.length,
  };
}
