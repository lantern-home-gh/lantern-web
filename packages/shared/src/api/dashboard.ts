// dashboard.ts: Home's cards and how they're laid out on the wire: a member's own layout through /me/dashboard, a
// display's in its settings, and the household's in its, which the others show.

// A layout lists cards in their order, each shown or hidden, and since the grid (#1798) each with its column, row,
// width, and height on a 12-column grid, with one scale for the whole of Home. Read back, it always holds every card
// this code knows: one it doesn't know is left out, and one added since follows the rest, shown unless it starts hidden
// (docs/decisions/495-dashboard-arrangements.md, 1797-dashboard-layout.md). `layoutCards` (dashboard-layout.ts) gives
// every card its place.

import * as z from "zod";

/**
 * Home's cards, in the order a household starts with (SPEC Section 8.3): today and the week ahead with the weather,
 * today's meals, the grocery list, the to-dos due, the countdowns, each member's chores, and a photo. Modules add
 * theirs as they ship (DASH-3).
 */
export const DASHBOARD_CARDS = [
  "agenda",
  "meals",
  "grocery",
  "todos",
  "countdowns",
  "chores",
  "photos",
  "budget",
] as const;

/**
 * The cards a household starts without, which someone turns on in Customise: This month (BUD-6), the budget's, which
 * only adults see in the app while the budget is on, and never a display.
 */
export const HIDDEN_BY_DEFAULT: ReadonlySet<(typeof DASHBOARD_CARDS)[number]> = new Set(["budget"]);

export const dashboardCardSchema = z.enum(DASHBOARD_CARDS);

/** How many columns Home's grid has. */
export const GRID_COLUMNS = 12;

/** The lowest row a card may be written at, and the tallest a card may be written: far past any real Home. */
export const MAX_GRID_ROW = 200;
export const MAX_CARD_HEIGHT = 24;

/** A card's size on the grid, in columns and rows. */
export interface CardSize {
  readonly width: number;
  readonly height: number;
}

/** A card's sizes: the one it's placed at the first time, and the smallest and largest it may be made. */
export interface CardSizes {
  readonly initial: CardSize;
  readonly min: CardSize;
  readonly max: CardSize;
}

/**
 * Each card's sizes, in columns and rows. Every card starts four columns wide, a third of the grid, which is how wide
 * each of the three columns an arrangement from before the grid is read into is (`layoutCards`), and none needs more
 * than four columns at the least, so each fits there. The agenda starts tall, the photo card squareish, the
 * countdowns short; the agenda and each member's chores may fill the grid's width.
 */
export const CARD_SIZES: Readonly<Record<DashboardCard, CardSizes>> = {
  agenda: {
    initial: { width: 4, height: 6 },
    min: { width: 3, height: 3 },
    max: { width: 12, height: 12 },
  },
  meals: {
    initial: { width: 4, height: 3 },
    min: { width: 3, height: 2 },
    max: { width: 8, height: 8 },
  },
  grocery: {
    initial: { width: 4, height: 3 },
    min: { width: 2, height: 2 },
    // As large as the to-dos card, since from four by four it lists its items as rows (#1815).
    max: { width: 8, height: 10 },
  },
  todos: {
    initial: { width: 4, height: 4 },
    min: { width: 3, height: 2 },
    max: { width: 8, height: 10 },
  },
  countdowns: {
    initial: { width: 4, height: 2 },
    min: { width: 2, height: 2 },
    max: { width: 6, height: 6 },
  },
  chores: {
    initial: { width: 4, height: 4 },
    min: { width: 3, height: 2 },
    max: { width: 12, height: 10 },
  },
  photos: {
    initial: { width: 4, height: 4 },
    min: { width: 2, height: 2 },
    max: { width: 8, height: 8 },
  },
  budget: {
    initial: { width: 4, height: 3 },
    min: { width: 3, height: 2 },
    max: { width: 8, height: 6 },
  },
};

/** Home's scale, in percent: from 75 to 150 in steps of 5, 100 by default (DASH-2). */
export const DASHBOARD_SCALE = { min: 75, max: 150, step: 5, initial: 100 } as const;

/** A scale as written. */
export const dashboardScaleSchema = z
  .int()
  .min(DASHBOARD_SCALE.min)
  .max(DASHBOARD_SCALE.max)
  .multipleOf(DASHBOARD_SCALE.step);

/** A scale as stored or answered, read without failing: one that doesn't read is the default. */
export const storedScaleSchema = dashboardScaleSchema
  .catch(DASHBOARD_SCALE.initial)
  .default(DASHBOARD_SCALE.initial);

/** A card's place and size as written: a column and a row from 1, a width in columns, and a height in rows. */
const placeSchema = z.object({
  column: z.int().min(1).max(GRID_COLUMNS),
  row: z.int().min(1).max(MAX_GRID_ROW),
  width: z.int().min(1).max(GRID_COLUMNS),
  height: z.int().min(1).max(MAX_CARD_HEIGHT),
});

/** A place as stored, read leniently: any whole numbers, which `layoutCards` brings within the grid and the card. */
const storedPlaceSchema = z.object({
  column: z.int(),
  row: z.int(),
  width: z.int(),
  height: z.int(),
});

/**
 * A card in a layout and whether it shows, with its place and size on the grid; an entry from before the grid has
 * none, and `layoutCards` gives it one.
 */
export const dashboardEntrySchema = z
  .object({ card: dashboardCardSchema, visible: z.boolean() })
  .extend(placeSchema.partial().shape)
  .refine(
    (entry) => {
      const given = [entry.column, entry.row, entry.width, entry.height].filter(
        (value) => value !== undefined,
      );
      return given.length === 0 || given.length === 4;
    },
    { message: "A card's column, row, width, and height go together" },
  );

const storedEntryBaseSchema = z.object({ card: dashboardCardSchema, visible: z.boolean() });

/**
 * Entries read leniently: each one that reads as an entry, any other (a card this code doesn't have) left out. A place
 * that doesn't read leaves its card without one, for `layoutCards` to place, rather than losing the card.
 *
 * @returns The schema.
 */
function knownEntriesSchema() {
  return z.array(z.unknown()).transform((entries) =>
    entries.flatMap((entry): DashboardEntry[] => {
      const base = storedEntryBaseSchema.safeParse(entry);
      if (!base.success) return [];
      const place = storedPlaceSchema.safeParse(entry);
      return [place.success ? { ...base.data, ...place.data } : base.data];
    }),
  );
}

/** A layout as written: each card at most once, in its order. A card left out follows, shown. */
export const dashboardArrangementSchema = z
  .array(dashboardEntrySchema)
  .refine((entries) => new Set(entries.map((entry) => entry.card)).size === entries.length, {
    message: "Each card can be listed once",
  });

/**
 * An arrangement as stored, read without failing: an entry this code can't read (a card from a later version, after a
 * rollback) is left out, and a value that isn't a list reads as none.
 */
export const storedArrangementSchema = knownEntriesSchema().optional().catch(undefined);

/**
 * Body of PUT /me/dashboard: the member's whole layout, and its scale; a body without a scale, as a client from before
 * the grid sends, keeps the one stored.
 */
export const dashboardUpdateSchema = z.object({
  cards: dashboardArrangementSchema,
  scale: dashboardScaleSchema.optional(),
});

/**
 * Whose arrangement a dashboard shows: the member's own, a display's own (#813), or the household's, which displays and
 * members without their own see.
 */
export const DASHBOARD_SOURCES = ["member", "display", "household"] as const;

/**
 * What GET, PUT, and DELETE /me/dashboard answer: every card, in order, each with its place and size, the scale, and
 * whose layout it is.
 */
export const dashboardSchema = z.object({
  // Read leniently: a card added since this bundle was built made GET /me/dashboard throw in an open tab or a pinned
  // app (#1351); left out, it follows as arrangeCards would place it.
  cards: knownEntriesSchema(),
  scale: storedScaleSchema,
  source: z.enum(DASHBOARD_SOURCES),
});

export type DashboardCard = z.infer<typeof dashboardCardSchema>;
export type DashboardEntry = z.infer<typeof dashboardEntrySchema>;
/** A card's place and size on the grid. */
export type CardPlace = z.infer<typeof placeSchema>;
/** A card in a layout as read back, with its place and size. */
export type PlacedEntry = DashboardEntry & CardPlace;
export type DashboardUpdate = z.infer<typeof dashboardUpdateSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;

/**
 * An arrangement, complete: its cards in its order, a card listed twice kept where it first stands, then every card it
 * doesn't list (one added to the code since) in the default order, shown unless it starts hidden. None is the default:
 * every card, shown but those. A listed card keeps its place and size, if it has them; `layoutCards` places the rest.
 *
 * @param entries - The arrangement, as stored or as written; none for the default.
 * @returns Every card, in order.
 */
export function arrangeCards(entries: readonly DashboardEntry[] | undefined): DashboardEntry[] {
  const placed = new Set<DashboardCard>();
  const listed = (entries ?? []).filter((entry) => {
    if (placed.has(entry.card)) return false;
    placed.add(entry.card);
    return true;
  });
  return [
    ...listed,
    ...DASHBOARD_CARDS.filter((card) => !placed.has(card)).map((card) => ({
      card,
      visible: !HIDDEN_BY_DEFAULT.has(card),
    })),
  ];
}
