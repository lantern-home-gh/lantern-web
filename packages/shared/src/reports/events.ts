// events.ts: the fixed list of events a usage report can name, each with its own schema of counts, durations, and
// choices from fixed sets.

// TEL-2 (#1871, SPEC Section 6.21). Every event's fields are strict objects of numbers, booleans, and enums, so free
// text has no field to go in: an unknown event, an extra field, or a string outside its set is refused. A new event is
// added here, with its schema, before any screen sends it.
import * as z from "zod";
import { IMPORT_REPORT_SITES } from "../api/import-reports";

/** A count of things, such as a bill's parts or the lines imported. */
const count = z.int().min(0).max(100_000);

/** A duration in milliseconds, at most a day. */
const duration = z.int().min(0).max(86_400_000);

/** Each event's fields, by its name. */
export const REPORT_EVENT_FIELDS = {
  /** A chore checked off: where from, and whether it waits for approval. */
  "chore.completed": z.strictObject({
    from: z.enum(["chores", "home", "today-panel"]),
    approval: z.boolean(),
  }),
  /** A routine run to its last step. */
  "routine.finished": z.strictObject({ steps: count, took: duration }),
  /** A habit logged once more. */
  "habit.logged": z.strictObject({ period: z.enum(["day", "week"]) }),
  /** An item added to a list: how. */
  "list.item_added": z.strictObject({
    via: z.enum(["quick-add", "voice", "suggestion", "meals", "editor"]),
    list: z.enum(["grocery", "todo", "other"]),
  }),
  /** An event added to the calendar. */
  "calendar.event_added": z.strictObject({ allDay: z.boolean(), repeats: z.boolean() }),
  /** A meal planned: a recipe or free text, and how many days of leftovers. */
  "meal.planned": z.strictObject({ kind: z.enum(["recipe", "text"]), leftovers: count }),
  /** A recipe added from elsewhere: how it was read. */
  "recipe.imported": z.strictObject({
    source: z.enum(["link", "caption", "ai-caption", "recipe-box", "manual"]),
  }),
  /**
   * The first save of a recipe imported from a link, or of the manual entry it led to (FB-5): its site and outcome, and
   * how it differed from what was read, in counts only.
   */
  "recipe.import_checked": z.strictObject({
    site: z.enum(IMPORT_REPORT_SITES),
    outcome: z.enum(["imported", "no_recipe"]),
    titleChanged: z.boolean(),
    ingredientsAdded: count,
    ingredientsRemoved: count,
    stepsAdded: count,
    stepsRemoved: count,
    movedToSteps: count,
    movedToIngredients: count,
  }),
  /** Cook mode opened, and how long it stayed open. */
  "recipe.cooked": z.strictObject({ steps: count, took: duration }),
  /** A transaction added: how, and how many categories and adults it's spread over. */
  "budget.entry_added": z.strictObject({
    via: z.enum(["quick-add", "editor", "receipt", "import"]),
    parts: count,
    split: z.boolean(),
  }),
  /** A bank statement imported: how many lines it added and skipped. */
  "budget.statement_imported": z.strictObject({ added: count, skipped: count }),
  /** An AI import started: what was given. */
  "ai.import_started": z.strictObject({ kind: z.enum(["text", "pdf", "photo"]) }),
  /** Home's layout saved: for which devices, and how many cards it shows. */
  "home.customised": z.strictObject({
    devices: z.enum(["all", "this-device"]),
    cards: count,
  }),
  /** A wall display paired. */
  "display.paired": z.strictObject({}),
  /** The screen pulled down to refresh, on a phone. */
  "app.pulled_to_refresh": z.strictObject({}),
} as const;

/** The events a report can name. */
export const REPORT_EVENTS = Object.keys(REPORT_EVENT_FIELDS) as ReportEventName[];

/** An event's name. */
export type ReportEventName = keyof typeof REPORT_EVENT_FIELDS;

/**
 * A named event with its fields, checked against that event's own schema.
 *
 * @returns The schema: a union of `{ name, fields }` for every event.
 * @throws Error if the list were empty, which it never is.
 */
function eventSchema() {
  const [first, ...rest] = Object.entries(REPORT_EVENT_FIELDS).map(([name, fields]) =>
    z.strictObject({ name: z.literal(name), fields }),
  );
  if (first === undefined) throw new Error("No report events");
  return z.discriminatedUnion("name", [first, ...rest]);
}

/** A named event and its fields. */
export const reportEventSchema = eventSchema();

/** A named event and its fields. */
export type ReportEvent = {
  [Name in ReportEventName]: {
    readonly name: Name;
    readonly fields: z.infer<(typeof REPORT_EVENT_FIELDS)[Name]>;
  };
}[ReportEventName];
