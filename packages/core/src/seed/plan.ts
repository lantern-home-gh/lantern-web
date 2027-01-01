// plan.ts: the demo household as data.

// Its members, calendars, and events, with fixed ids and dates relative to "today" in the household's zone, so the same
// day always yields the same household, and tests under a frozen clock see the same one. Pure: nothing here touches the
// database or the clock.

import {
  categorize,
  parseIngredientLine,
  parseIngredientLines,
  productKey,
  startOfWeek,
  Temporal,
  type Aisle,
  type Buddy,
  type ListType,
  type MemberColor,
  type MemberRole,
  type TemplateEntry,
  type UnitCode,
} from "@app/shared";
import type { When } from "../calendar/types";

/**
 * The household's zone unless the seed is given another, and its conventions: a US household, so the demo shows a
 * 12-hour clock and a Sunday week. The browser demo gives the visitor's own zone instead (`SeedOptions.timeZone`).
 */
export const DEMO_TIME_ZONE = "America/New_York";

/** The demo admin's login. The password is never part of the plan: the seeder makes a random one each time. */
export const DEMO_ADMIN_EMAIL = "alex@example.com";

/** Grandma Rose's login, the demo's contributor (APP-5), with a random password made the same way. */
export const DEMO_CONTRIBUTOR_EMAIL = "rose@example.com";

export interface DemoMember {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly avatarEmoji: string | null;
  /** A buddy avatar from the set, which the demo's children have (THM-3). */
  readonly buddyId?: Buddy;
  readonly role: MemberRole;
  readonly birthday: Temporal.PlainDate | null;
  readonly sortOrder: number;
}

export interface DemoCalendar {
  readonly id: string;
  readonly kind: "local" | "birthdays" | "meals" | "todos";
  readonly name: string;
  readonly color: MemberColor;
  readonly sortOrder: number;
  readonly defaultMemberIds: readonly string[];
  /** Shown unless false, as the Meals calendar starts. */
  readonly visible?: boolean;
}

export interface DemoEvent {
  readonly id: string;
  readonly calendarId: string;
  readonly title: string;
  readonly location: string | null;
  readonly when: When;
  readonly rrule: string | null;
  /** `null` follows the calendar's default members. */
  readonly memberIds: readonly string[] | null;
}

/** A keyword rule (CAL-2): the filler events without members of their own show under these. */
export interface DemoRule {
  readonly id: string;
  readonly pattern: string;
  readonly memberIds: readonly string[];
}

/** A countdown (CAL-10): to an event's next occurrence or to a member's next birthday. */
export interface DemoCountdown {
  readonly id: string;
  readonly title: string;
  readonly emoji: string;
  readonly eventId: string | null;
  readonly birthdayMemberId: string | null;
  readonly memberIds: readonly string[];
}

/** An item on a demo list (LST-2): checked ones were checked the evening before. */
export interface DemoListItem {
  readonly id: string;
  readonly text: string;
  readonly quantity: number | null;
  readonly unit: UnitCode | null;
  readonly category: Aisle | null;
  /** Who it is for: several people only on a to-do (LST-8). */
  readonly assigneeIds: readonly string[];
  readonly checkedAt: Temporal.Instant | null;
  readonly sortOrder: number;
  /** A grocery item's product (LST-10), from `withProducts`. */
  readonly productId?: string;
  /** A to-do's due day, its time (`HH:MM`), and its note (LST-8); none on other lists. */
  readonly dueDate?: Temporal.PlainDate;
  readonly dueTime?: string;
  readonly note?: string;
  /** Its thread (LST-13), oldest first. */
  readonly comments?: readonly DemoComment[];
}

/** A comment on a demo list's item. */
export interface DemoComment {
  readonly id: string;
  readonly memberId: string;
  readonly text: string;
  readonly createdAt: Temporal.Instant;
  /** Its link's preview, as the worker would have left it; the demo fetches nothing. */
  readonly link?: { readonly url: string; readonly title: string; readonly siteName: string };
}

/** A demo store (LST-9) and its layout: the categories it walks first, with their aisle labels; the rest follow. */
export interface DemoStore {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly layout: readonly { readonly category: Aisle; readonly aisleLabel: string | null }[];
}

/** A demo chore (CHR-1), its assignees in rotation order. */
export interface DemoChore {
  readonly id: string;
  readonly title: string;
  readonly emoji: string;
  readonly rrule: string;
  readonly startsOn: Temporal.PlainDate;
  /** "HH:MM", in order. */
  readonly dueTimes: readonly string[];
  readonly points: number;
  readonly showOnDisplay: boolean;
  readonly rotation: "none" | "round_robin";
  readonly assigneeIds: readonly string[];
  readonly missedPolicy: "rollover" | "expire";
}

/** A demo routine (CHR-5): whose, its window and days, its points, and its steps in order. */
export interface DemoRoutine {
  readonly id: string;
  readonly memberId: string;
  readonly name: string;
  /** "HH:MM". */
  readonly windowStart: string;
  readonly windowEnd: string;
  /** Temporal's weekdays (Monday is 1). */
  readonly days: readonly number[];
  readonly points: number;
  readonly steps: readonly {
    readonly id: string;
    readonly title: string;
    readonly emoji: string;
  }[];
}

/** A demo chore's occurrence done: whose, at which time of the day, and when. */
export interface DemoChoreCompletion {
  readonly id: string;
  readonly choreId: string;
  readonly date: Temporal.PlainDate;
  readonly time: string | null;
  readonly memberId: string;
  readonly completedAt: Temporal.Instant;
}

/** A demo reward (RWD-3): its cost, any limit, and who it's for (none for everyone). */
export interface DemoReward {
  readonly id: string;
  readonly title: string;
  readonly emoji: string;
  readonly cost: number;
  readonly quantityRemaining: number | null;
  readonly memberIds: readonly string[];
}

/** A demo habit (RWD-6): whose, its target per period, its points, and the days logged, each counting one. */
export interface DemoHabit {
  readonly id: string;
  readonly memberId: string;
  readonly title: string;
  readonly emoji: string;
  readonly target: number;
  readonly period: "day" | "week";
  readonly points: number;
  readonly logged: readonly Temporal.PlainDate[];
}

/** A demo points entry (RWD-2): a starting balance, a done chore's points, or a habit's logged day's. */
export interface DemoPointEntry {
  readonly id: string;
  readonly memberId: string;
  readonly delta: number;
  readonly reason: "adjustment" | "chore" | "habit";
  readonly note?: string;
  /** What earned it, as the app's own writers reference it: a chore's occurrence, or a habit's day. */
  readonly refType?: string;
  readonly refId?: string;
  /** When it was written: the week's recap and the chores' history count entries by it. */
  readonly createdAt: Temporal.Instant;
}

/** A demo meal slot (MEAL-1): the four defaults, by kind. */
export interface DemoMealSlot {
  readonly id: string;
  readonly kind: "breakfast" | "lunch" | "dinner" | "snack";
  readonly color: MemberColor;
  readonly sortOrder: number;
}

/** A demo recipe (MEAL-3), its ingredients as lines for the parser. */
export interface DemoRecipe {
  readonly id: string;
  /** Its placeholder photo's id (kind 9); the files are drawn at seed time. */
  readonly photoId: string;
  readonly title: string;
  readonly sourceUrl: string | null;
  readonly servings: number;
  readonly yieldText: string | null;
  readonly prepMinutes: number | null;
  readonly cookMinutes: number | null;
  readonly totalMinutes: number | null;
  readonly ingredientLines: readonly string[];
  readonly steps: readonly { readonly text: string; readonly section?: string }[];
  readonly tags: readonly string[];
  readonly favorite: boolean;
  /** Members' own stars, 1 to 5 each (MEAL-3, #1804); the recipe shows their average. */
  readonly ratings: readonly DemoRecipeRating[];
}

/** One member's demo rating of a recipe. */
export interface DemoRecipeRating {
  readonly memberId: string;
  readonly stars: number;
}

/** A demo Made it (MEAL-3): a day a recipe was made, before this week, with an optional note. */
export interface DemoRecipeCook {
  readonly id: string;
  readonly recipeId: string;
  readonly date: Temporal.PlainDate;
  readonly note: string | null;
  readonly memberId: string;
}

/** A demo meal in the planner (MEAL-2): a recipe or free text, on a day of this week. */
export interface DemoMealEntry {
  readonly id: string;
  readonly date: Temporal.PlainDate;
  readonly slotId: string;
  readonly recipeId: string | null;
  readonly freeText: string | null;
  readonly memberIds: readonly string[];
}

/** A demo list (LST-1). */
export interface DemoList {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly icon: string;
  readonly type: ListType;
  readonly isDefaultGrocery: boolean;
  readonly sortOrder: number;
  readonly items: readonly DemoListItem[];
}

/** One of the demo household's products (LST-10), with the one key it was made with. */
export interface DemoProduct {
  readonly id: string;
  readonly name: string;
  readonly category: Aisle | null;
  readonly key: string;
  /** When an item for it was last checked off, as checking it would have recorded; null if none was. */
  readonly lastBoughtAt: Temporal.Instant | null;
}

export interface DemoPlan {
  readonly household: {
    readonly id: string;
    readonly name: string;
    readonly timezone: string;
    readonly locale: string;
    readonly timeFormat: "h12" | "h24";
    readonly weekStart: number;
    readonly units: "metric" | "imperial";
    readonly location: { readonly label: string; readonly lat: number; readonly lon: number };
  };
  readonly adminId: string;
  readonly members: readonly DemoMember[];
  readonly calendars: readonly DemoCalendar[];
  readonly events: readonly DemoEvent[];
  readonly rules: readonly DemoRule[];
  readonly countdowns: readonly DemoCountdown[];
  readonly lists: readonly DemoList[];
  readonly products: readonly DemoProduct[];
  readonly stores: readonly DemoStore[];
  readonly chores: readonly DemoChore[];
  readonly routines: readonly DemoRoutine[];
  readonly rewards: readonly DemoReward[];
  /** Savings goals (RWD-5): the reward each member saves for, by id. */
  readonly savingsGoals: readonly { readonly memberId: string; readonly rewardId: string }[];
  readonly habits: readonly DemoHabit[];
  readonly choreCompletions: readonly DemoChoreCompletion[];
  readonly pointEntries: readonly DemoPointEntry[];
  readonly mealSlots: readonly DemoMealSlot[];
  readonly recipes: readonly DemoRecipe[];
  readonly recipeCooks: readonly DemoRecipeCook[];
  readonly mealEntries: readonly DemoMealEntry[];
  /** Grocery items that came from recipes (MEAL-4): the item and the recipe, by id. */
  readonly listItemRecipes: readonly { readonly listItemId: string; readonly recipeId: string }[];
  /** A template week (MEAL-8), "Usual week": this week's dinners. */
  readonly mealTemplate: {
    readonly id: string;
    readonly name: string;
    readonly entries: readonly TemplateEntry[];
  };
}

/**
 * A fixed, valid UUIDv7-shaped id: the same row gets the same id in every seed (the seed is idempotent per id).
 *
 * @param kind - The table: 0 household, 1 member, 2 calendar, 3 event, 4 member rule, 5 countdown, 6 list, 7 list
 *   item, 8 aisle keyword (retired), 9 photo, 10 recipe, 11 meal slot, 12 meal entry, 13 meal template, 14 recipe
 *   cook, 15 product, 16 store, 17 chore, 18 points entry, 19 chore completion, 20 routine, 21 routine step, 22
 *   album, made up for the demo's Immich, 23 an Immich album and 24 an Immich asset, 25 reward, 26 habit, and the
 *   budget's (budget-plan.ts): 27 budget, 28 category, 29 plan, 30 transaction, 31 share, 32 repayment, 33 repeat,
 *   34 merchant, 35 merchant alias, 36 a transaction's part.
 * @param n - The row's number within it.
 * @returns The id.
 */
export function demoId(kind: number, n: number): string {
  return `019a0000-de30-7000-8${kind.toString(16).padStart(3, "0")}-${n.toString(16).padStart(12, "0")}`;
}

/**
 * A small seeded generator (mulberry32): the filler events are "random" but the same for every seed.
 *
 * @param seed - The seed.
 * @returns A function giving numbers in [0, 1).
 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The demo household's id, the same in every demo. */
export const DEMO_HOUSEHOLD = demoId(0, 1);

const ALEX = demoId(1, 1);
const SAM = demoId(1, 2);
const MAYA = demoId(1, 3);
const LEO = demoId(1, 4);
const ROSE = demoId(1, 5);

const FAMILY = demoId(2, 1);
const SCHOOL = demoId(2, 2);
const WORK = demoId(2, 3);
const ACTIVITIES = demoId(2, 4);
const BIRTHDAYS = demoId(2, 5);

/** Filler titles and the calendar each belongs on. */
const FILLER: readonly (readonly [string, string])[] = [
  ["Playdate", FAMILY],
  ["Grocery run", FAMILY],
  ["Vet appointment", FAMILY],
  ["Book club", FAMILY],
  ["Yoga", ACTIVITIES],
  ["Birthday party", FAMILY],
  ["Science fair", SCHOOL],
  ["Car service", FAMILY],
  ["Coffee with Pat", WORK],
  ["Bake sale", SCHOOL],
  ["Field trip", SCHOOL],
  ["Guitar lesson", ACTIVITIES],
  ["Date night", FAMILY],
  ["Doctor's appointment", FAMILY],
];

/** The dinner slot among the default four (kind 11). */
const DINNER_SLOT = demoId(11, 3);

/** This week's dinners, by day of the week: a recipe or free text. The "Usual week" template keeps them too. */
const DINNERS: readonly (readonly [number, string | null, string | null])[] = [
  [0, demoId(10, 1), null],
  [1, demoId(10, 2), null],
  [2, demoId(10, 3), null],
  [3, null, "Leftovers"],
  [4, demoId(10, 5), null],
  [5, null, "Takeaway pizza"],
  [6, demoId(10, 2), null],
];

/**
 * The demo household for a given day.
 *
 * @param today - Today in `zone`; every date and time is placed relative to it.
 * @param zone - The household's time zone, {@link DEMO_TIME_ZONE} by default. Every timed event, completion, and list
 *   date is the same wall-clock time in whichever zone, so the family's 8 AM drop-off reads 8 AM wherever it's seeded.
 * @param now - The moment it's seeded, on `today`: this morning's chores done after it are left out, with their points.
 *   Without it every one is kept, as for a test's fixed day.
 * @returns The plan: one admin, an adult, two children, a grandparent, four local calendars and Birthdays, and events
 *   covering the cases the calendar has to draw: recurring series, all-day, multi-day, overlapping, and one that
 *   crosses midnight.
 * @throws Error if the plan loses its camping trip, which a countdown points at (it can't, short of an edit here).
 */
export function demoPlan(
  today: Temporal.PlainDate,
  zone: string = DEMO_TIME_ZONE,
  now?: Temporal.Instant,
): DemoPlan {
  // The demo household's week starts on Sunday (its `weekStart` below), so the meal plan fills the week in view.
  const weekStart = startOfWeek(today, 0);
  // A wall-clock time on a day, as an instant. The zone does the DST arithmetic, so 09:30 stays 09:30 on either side
  // of a change.
  const on = (date: Temporal.PlainDate, time: string): Temporal.Instant =>
    date.toZonedDateTime({ timeZone: zone, plainTime: Temporal.PlainTime.from(time) }).toInstant();
  // The same, on a day relative to today.
  const at = (day: number, time: string): Temporal.Instant => on(today.add({ days: day }), time);
  const timed = (day: number, start: string, end: string, endDay = day): When => ({
    allDay: false,
    start: at(day, start),
    end: at(endDay, end),
    tzid: zone,
  });
  const allDay = (first: number, afterLast: number): When => ({
    allDay: true,
    startDate: today.add({ days: first }),
    endDate: today.add({ days: afterLast }),
  });
  // Series start on the matching weekday four weeks back, so a rule's first occurrence is one of its own days and
  // the weeks before and after today are full.
  const monday = today.subtract({ days: today.dayOfWeek - 1, weeks: 4 });
  const fromMonday = (weekday: number): number => monday.add({ days: weekday }).since(today).days;

  let n = 0;
  // The next event's id, in the order written.
  const nextEventId = (): string => {
    n += 1;
    return demoId(3, n);
  };
  const event = (
    calendarId: string,
    title: string,
    when: When,
    options: { rrule?: string; memberIds?: readonly string[]; location?: string } = {},
  ): DemoEvent => ({
    id: nextEventId(),
    calendarId,
    title,
    location: options.location ?? null,
    when,
    rrule: options.rrule ?? null,
    memberIds: options.memberIds ?? null,
  });

  const events: DemoEvent[] = [
    // Recurring series.
    event(SCHOOL, "School drop-off", timed(fromMonday(0), "08:00", "08:30"), {
      rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
      memberIds: [ALEX, MAYA, LEO],
    }),
    event(WORK, "Team standup", timed(fromMonday(0), "09:30", "09:45"), {
      rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    }),
    event(ACTIVITIES, "Soccer practice", timed(fromMonday(1), "17:00", "18:30"), {
      rrule: "FREQ=WEEKLY;BYDAY=TU,TH",
      memberIds: [MAYA],
      location: "Prospect Park, Long Meadow",
    }),
    event(ACTIVITIES, "Piano lesson", timed(fromMonday(2), "16:00", "16:45"), {
      rrule: "FREQ=WEEKLY;BYDAY=WE",
      memberIds: [LEO],
    }),
    event(FAMILY, "Family movie night", timed(fromMonday(4), "19:00", "21:00"), {
      rrule: "FREQ=WEEKLY;BYDAY=FR",
      memberIds: [ALEX, SAM, MAYA, LEO],
    }),
    event(FAMILY, "Trash and recycling out", timed(fromMonday(6), "19:00", "19:15"), {
      rrule: "FREQ=WEEKLY;BYDAY=SU",
      memberIds: [SAM],
    }),
    // All-day, and several days long.
    event(FAMILY, "Grandma Rose visiting", allDay(-1, 3), { memberIds: [ROSE] }),
    event(SCHOOL, "Library books due", allDay(1, 2), { memberIds: [LEO] }),
    event(SCHOOL, "No school: teacher training", allDay(4, 5)),
    event(FAMILY, "Camping trip", allDay(9, 12), {
      memberIds: [ALEX, SAM, MAYA, LEO],
      location: "Harriman State Park",
    }),
    // Two that overlap this morning, so the day and week views have to lay them side by side.
    event(FAMILY, "Dentist: Maya", timed(0, "10:00", "11:00"), {
      memberIds: [ALEX, MAYA],
      location: "Smile Bright Dental, 5th Ave",
    }),
    event(FAMILY, "Call with the plumber", timed(0, "10:30", "11:00"), { memberIds: [SAM] }),
    event(WORK, "Lunch with Jordan", timed(1, "12:30", "13:30"), { memberIds: [ALEX] }),
    event(SCHOOL, "Parent-teacher conference", timed(2, "15:30", "16:00"), {
      memberIds: [ALEX, SAM],
    }),
    event(ACTIVITIES, "Swim meet", timed(5, "08:00", "12:00"), { memberIds: [MAYA] }),
    event(FAMILY, "Haircuts", timed(-2, "11:00", "12:00"), { memberIds: [MAYA, LEO] }),
    // One that crosses midnight.
    event(WORK, "Red-eye flight home", timed(6, "22:45", "06:10", 7), { memberIds: [SAM] }),
  ];
  const camping = events.find((demo) => demo.title === "Camping trip");
  if (camping === undefined) throw new Error("The demo has a camping trip.");

  // Filler from the seeded generator: the same sixteen events, on the same days relative to today, every time.
  const random = seededRandom(2026);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const everyone = [ALEX, SAM, MAYA, LEO, ROSE];
  for (let i = 0; i < 16; i += 1) {
    const [title, calendarId] = pick(FILLER);
    const day = -14 + Math.floor(random() * 36);
    const startMinutes = (8 + Math.floor(random() * 11)) * 60 + (random() < 0.5 ? 0 : 30);
    const length = pick([30, 60, 90, 120]);
    const clock = (minutes: number): string =>
      `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const first = pick(everyone);
    const second = random() < 0.4 ? pick(everyone.filter((id) => id !== first)) : undefined;
    events.push(
      event(calendarId, title, timed(day, clock(startMinutes), clock(startMinutes + length)), {
        memberIds: second === undefined ? [first] : [first, second],
      }),
    );
  }

  // This morning's feeding and Maya's bed, done, each with its chore's points and the id of their entry. One done after
  // `now` (a reset at dawn, or the browser demo opened early in the visitor's zone) hasn't happened yet, so it's left
  // out with its points rather than shown done in the future.
  const doneToday: readonly (readonly [DemoChoreCompletion, number, string])[] = [
    [
      {
        id: demoId(19, 1),
        choreId: demoId(17, 1),
        date: today,
        time: "07:30",
        memberId: SAM,
        completedAt: at(0, "07:42"),
      },
      1,
      demoId(18, 3),
    ],
    [
      {
        id: demoId(19, 2),
        choreId: demoId(17, 2),
        date: today,
        time: null,
        memberId: MAYA,
        completedAt: at(0, "07:15"),
      },
      2,
      demoId(18, 4),
    ],
  ];
  const morning = doneToday.filter(
    ([completion]) =>
      now === undefined || Temporal.Instant.compare(completion.completedAt, now) <= 0,
  );

  // Maya reads five days a week (RWD-6), logged Monday to Friday of the two whole weeks before this one and this
  // week's weekdays before today, leaving today for her to log. A streak counts whole weeks cut by the household's week
  // start, and the week under way doesn't break it until it's over, so whichever day this is seeded her streak is two
  // weeks (three on a Saturday, once this week's five are in). Those two weeks are the household's first on Lantern.
  const lanternSince = weekStart.subtract({ weeks: 2 });
  const reading: DemoHabit = {
    id: demoId(26, 1),
    memberId: MAYA,
    title: "Read 20 minutes",
    emoji: "📚",
    target: 5,
    period: "week",
    points: 1,
    logged: Array.from({ length: 21 }, (_, day) => lanternSince.add({ days: day })).filter(
      (day) => day.dayOfWeek <= 5 && Temporal.PlainDate.compare(day, today) < 0,
    ),
  };

  // The ledger, as the app's own writers would have left it. Each entry is dated: the week's recap counts what was
  // written in the week, and History counts chores' and routines' points the same way.
  // - The balances from before Lantern, entered the evening before the household's first week on it, so no week's
  //   recap Lantern was used in counts them as earned. Maya's leaves room for the stars her reading has earned since,
  //   so her balance stays short of the movie night she saves for.
  // - Each of this morning's chores' points, written as it was done, under the reference `completeOccurrence` writes.
  // - Each logged reading day's star, under the reference `logHabit` matches its credits to (`habit_log`,
  //   `<habit>/<date>`): without it, a seeded day's log had earned nothing, so unticking it took nothing back and
  //   ticking it again paid out a star the day never lost.
  const startingBalance = on(lanternSince.subtract({ days: 1 }), "18:00");
  const pointEntries: DemoPointEntry[] = [
    {
      id: demoId(18, 1),
      memberId: MAYA,
      delta: 12,
      reason: "adjustment",
      note: "Before Lantern",
      createdAt: startingBalance,
    },
    {
      id: demoId(18, 2),
      memberId: LEO,
      delta: 17,
      reason: "adjustment",
      note: "Before Lantern",
      createdAt: startingBalance,
    },
    ...morning.map(([completion, points, entryId]): DemoPointEntry => {
      const key = `${completion.date.toString()}${completion.time === null ? "" : `T${completion.time}`}`;
      return {
        id: entryId,
        memberId: completion.memberId,
        delta: points,
        reason: "chore",
        refType: "chore_occurrence",
        refId: `${completion.choreId}/${key}`,
        createdAt: completion.completedAt,
      };
    }),
    ...reading.logged.map((date, index): DemoPointEntry => ({
      id: demoId(18, 101 + index),
      memberId: reading.memberId,
      delta: reading.points,
      reason: "habit",
      refType: "habit_log",
      refId: `${reading.id}/${date.toString()}`,
      createdAt: on(date, "19:30"),
    })),
  ];

  return withProducts({
    household: {
      id: DEMO_HOUSEHOLD,
      name: "The Rivera Family",
      timezone: zone,
      locale: "en-US",
      timeFormat: "h12",
      weekStart: 0,
      units: "imperial",
      // Stored only; nothing is fetched for it until an admin turns weather on.
      location: { label: "Brooklyn, New York, United States", lat: 40.6501, lon: -73.94958 },
    },
    adminId: ALEX,
    members: [
      {
        id: ALEX,
        name: "Alex",
        color: "coral",
        avatarEmoji: "🦊",
        role: "admin",
        birthday: null,
        sortOrder: 0,
      },
      {
        id: SAM,
        name: "Sam",
        color: "sky",
        avatarEmoji: "🐻",
        role: "adult",
        birthday: null,
        sortOrder: 1,
      },
      // Maya's birthday falls in two days, so the week view shows one.
      {
        id: MAYA,
        name: "Maya",
        color: "lime",
        avatarEmoji: "🐸",
        buddyId: "frog",
        role: "child",
        birthday: today.add({ days: 2 }).subtract({ years: 9 }),
        sortOrder: 2,
      },
      {
        id: LEO,
        name: "Leo",
        color: "orchid",
        avatarEmoji: "🚀",
        buddyId: "robot",
        role: "child",
        birthday: today.add({ days: 40 }).subtract({ years: 6 }),
        sortOrder: 3,
      },
      {
        id: ROSE,
        name: "Grandma Rose",
        color: "lavender",
        avatarEmoji: "🌹",
        role: "contributor",
        birthday: null,
        sortOrder: 4,
      },
    ],
    calendars: [
      {
        id: FAMILY,
        kind: "local",
        name: "Family",
        color: "slate",
        sortOrder: 0,
        defaultMemberIds: [],
      },
      {
        id: SCHOOL,
        kind: "local",
        name: "School",
        color: "sky",
        sortOrder: 1,
        defaultMemberIds: [MAYA, LEO],
      },
      {
        id: WORK,
        kind: "local",
        name: "Work",
        color: "periwinkle",
        sortOrder: 2,
        defaultMemberIds: [SAM],
      },
      {
        id: ACTIVITIES,
        kind: "local",
        name: "Activities",
        color: "lime",
        sortOrder: 3,
        defaultMemberIds: [MAYA, LEO],
      },
      {
        id: BIRTHDAYS,
        kind: "birthdays",
        name: "Birthdays",
        color: "coral",
        sortOrder: 0,
        defaultMemberIds: [],
      },
      {
        id: demoId(2, 6),
        kind: "meals",
        name: "Meals",
        color: "tangerine",
        sortOrder: 0,
        defaultMemberIds: [],
        visible: false,
      },
      {
        id: demoId(2, 7),
        kind: "todos",
        name: "To-dos",
        color: "sky",
        sortOrder: 0,
        defaultMemberIds: [],
      },
    ],
    events,
    rules: [
      { id: demoId(4, 1), pattern: "guitar", memberIds: [LEO] },
      { id: demoId(4, 2), pattern: "yoga", memberIds: [SAM] },
    ],
    countdowns: [
      {
        id: demoId(5, 1),
        title: "Camping trip",
        emoji: "🏕️",
        eventId: camping.id,
        birthdayMemberId: null,
        memberIds: [ALEX, SAM, MAYA, LEO],
      },
      {
        id: demoId(5, 2),
        title: "Leo's birthday",
        emoji: "🎂",
        eventId: null,
        birthdayMemberId: LEO,
        memberIds: [LEO],
      },
    ],
    lists: demoLists(at(-1, "18:30"), today),
    // A supermarket walked in the usual order with numbered aisles, and a warehouse club that starts with the bulk
    // household goods by the door (LST-9).
    stores: [
      {
        id: demoId(16, 1),
        name: "Fresh Market",
        sortOrder: 0,
        layout: [
          { category: "produce", aisleLabel: "Aisle 1" },
          { category: "bakery", aisleLabel: "Aisle 2" },
          { category: "deli", aisleLabel: null },
          { category: "meat_seafood", aisleLabel: "Back wall" },
          { category: "dairy_eggs", aisleLabel: "Aisle 5" },
        ],
      },
      {
        id: demoId(16, 2),
        name: "Warehouse club",
        sortOrder: 1,
        layout: [
          { category: "household", aisleLabel: "Aisle 30" },
          { category: "pets", aisleLabel: "Aisle 31" },
          { category: "beverages", aisleLabel: "Aisle 12" },
          { category: "snacks", aisleLabel: "Aisle 14" },
          { category: "frozen", aisleLabel: "Freezers" },
        ],
      },
    ],
    // Daily tasks and chores (CHR-1, #535): the cats fed twice a day by whoever, each child's bed, the bins and the
    // dishwasher in turn, and Alex's vitamins, kept off the displays. This morning's feeding and Maya's bed are done.
    chores: [
      {
        id: demoId(17, 1),
        title: "Feed the cats",
        emoji: "🐈",
        rrule: "FREQ=DAILY",
        startsOn: today.subtract({ days: 14 }),
        dueTimes: ["07:30", "18:00"],
        points: 1,
        showOnDisplay: true,
        rotation: "none",
        assigneeIds: [],
        missedPolicy: "expire",
      },
      {
        id: demoId(17, 2),
        title: "Make your bed",
        emoji: "🛏️",
        rrule: "FREQ=DAILY",
        startsOn: today.subtract({ days: 14 }),
        dueTimes: [],
        points: 2,
        showOnDisplay: true,
        rotation: "none",
        assigneeIds: [MAYA, LEO],
        missedPolicy: "expire",
      },
      {
        id: demoId(17, 3),
        title: "Bins out",
        emoji: "🗑️",
        rrule: "FREQ=WEEKLY;BYDAY=TH",
        startsOn: today.subtract({ days: 14 }),
        dueTimes: ["19:00"],
        points: 5,
        showOnDisplay: true,
        rotation: "round_robin",
        assigneeIds: [MAYA, LEO],
        missedPolicy: "rollover",
      },
      {
        id: demoId(17, 4),
        title: "Unload the dishwasher",
        emoji: "🍽️",
        rrule: "FREQ=WEEKLY;BYDAY=MO,WE,FR",
        startsOn: today.subtract({ days: 14 }),
        dueTimes: [],
        points: 3,
        showOnDisplay: true,
        rotation: "round_robin",
        assigneeIds: [SAM, MAYA, LEO],
        missedPolicy: "expire",
      },
      {
        id: demoId(17, 5),
        title: "Vitamins",
        emoji: "💊",
        rrule: "FREQ=DAILY",
        startsOn: today.subtract({ days: 14 }),
        dueTimes: ["08:00"],
        points: 0,
        showOnDisplay: false,
        rotation: "none",
        assigneeIds: [ALEX],
        missedPolicy: "expire",
      },
    ],
    // A routine (CHR-5): Maya's school mornings, a step at a time.
    routines: [
      {
        id: demoId(20, 1),
        memberId: MAYA,
        name: "Morning",
        windowStart: "06:30",
        windowEnd: "08:30",
        days: [1, 2, 3, 4, 5],
        points: 3,
        steps: [
          { id: demoId(21, 1), title: "Get dressed", emoji: "👕" },
          { id: demoId(21, 2), title: "Eat breakfast", emoji: "🥣" },
          { id: demoId(21, 3), title: "Brush teeth", emoji: "🦷" },
          { id: demoId(21, 4), title: "Pack your bag", emoji: "🎒" },
        ],
      },
    ],
    // The reward catalog (RWD-3): something small, something for the children, and a treat there's one of.
    rewards: [
      {
        id: demoId(25, 1),
        title: "Pick tonight's dessert",
        emoji: "🍨",
        cost: 15,
        quantityRemaining: null,
        memberIds: [],
      },
      {
        id: demoId(25, 2),
        title: "30 minutes of screen time",
        emoji: "🎮",
        cost: 20,
        quantityRemaining: null,
        memberIds: [MAYA, LEO],
      },
      {
        id: demoId(25, 3),
        title: "Movie night pick",
        emoji: "🎬",
        cost: 40,
        quantityRemaining: null,
        memberIds: [],
      },
      {
        id: demoId(25, 4),
        title: "Trip to the trampoline park",
        emoji: "🤸",
        cost: 120,
        quantityRemaining: 1,
        memberIds: [MAYA, LEO],
      },
    ],
    // Maya is saving for the movie night pick.
    savingsGoals: [{ memberId: MAYA, rewardId: demoId(25, 3) }],
    habits: [reading],
    choreCompletions: morning.map(([completion]) => completion),
    pointEntries,
    mealSlots: [
      { id: demoId(11, 1), kind: "breakfast", color: "sunflower", sortOrder: 0 },
      { id: demoId(11, 2), kind: "lunch", color: "lime", sortOrder: 1 },
      { id: demoId(11, 3), kind: "dinner", color: "coral", sortOrder: 2 },
      { id: demoId(11, 4), kind: "snack", color: "lavender", sortOrder: 3 },
    ],
    // Six recipes for the box, three of them favourites; links are on recipes.example.com, which never resolves. The
    // lines for the grocery items linked to them (below) name those items' products in units they add to, so adding the
    // recipes to the list merges into the items rather than adding beside them (MEAL-4).
    recipes: [
      {
        id: demoId(10, 1),
        photoId: demoId(9, 1),
        title: "Lemon roast chicken",
        sourceUrl: "https://recipes.example.com/lemon-roast-chicken",
        servings: 4,
        yieldText: null,
        prepMinutes: 15,
        cookMinutes: 80,
        totalMinutes: 95,
        ingredientLines: [
          "For the chicken:",
          "1.6 kg whole chicken",
          "2 lemons",
          "4 cloves garlic",
          "1 tbsp thyme leaves",
          "For the gravy:",
          "1 tbsp plain flour",
          "300 ml chicken stock",
        ],
        steps: [
          { text: "Heat the oven to 200°C (180°C fan).", section: "Roast" },
          {
            text: "Halve the lemons and push them into the chicken with the garlic.",
            section: "Roast",
          },
          { text: "Roast for 1 hour 20 minutes, then rest for 15 minutes.", section: "Roast" },
          {
            text: "Stir the flour into the pan juices, then whisk in the stock and simmer.",
            section: "Gravy",
          },
        ],
        tags: ["dinner", "sunday"],
        favorite: true,
        ratings: [
          { memberId: ALEX, stars: 5 },
          { memberId: SAM, stars: 4 },
          { memberId: MAYA, stars: 5 },
        ],
      },
      {
        id: demoId(10, 2),
        photoId: demoId(9, 2),
        title: "Spaghetti bolognese",
        sourceUrl: null,
        servings: 6,
        yieldText: null,
        prepMinutes: 15,
        cookMinutes: 60,
        totalMinutes: 75,
        ingredientLines: [
          "500 g beef mince",
          "1 onion, finely chopped",
          "2 carrots, grated",
          "2 tins diced tomatoes",
          "2 tbsp tomato purée",
          "500 g spaghetti",
        ],
        steps: [
          { text: "Brown the mince, then soften the onion and carrot with it." },
          { text: "Add the tomatoes and purée and simmer for 45 minutes." },
          { text: "Cook the spaghetti and serve with the sauce." },
        ],
        tags: ["dinner", "family"],
        favorite: true,
        ratings: [
          { memberId: ALEX, stars: 4 },
          { memberId: LEO, stars: 5 },
        ],
      },
      {
        id: demoId(10, 3),
        photoId: demoId(9, 3),
        title: "Chickpea curry",
        sourceUrl: "https://recipes.example.com/chickpea-curry?utm_source=demo",
        servings: 4,
        yieldText: null,
        prepMinutes: 10,
        cookMinutes: 25,
        totalMinutes: 35,
        ingredientLines: [
          "1 tbsp vegetable oil",
          "1 onion, chopped",
          "2 tbsp curry paste",
          "2 x 400 g tins chickpeas, drained",
          "400 ml coconut milk",
          "1 bag spinach",
        ],
        steps: [
          { text: "Soften the onion in the oil for 5 minutes." },
          { text: "Stir in the curry paste, then the chickpeas and coconut milk." },
          { text: "Simmer for 20 minutes, then wilt in the spinach." },
        ],
        tags: ["dinner", "vegan"],
        favorite: false,
        ratings: [
          { memberId: SAM, stars: 4 },
          { memberId: MAYA, stars: 3 },
          { memberId: LEO, stars: 4 },
        ],
      },
      {
        id: demoId(10, 4),
        photoId: demoId(9, 4),
        title: "Banana pancakes",
        sourceUrl: null,
        servings: 2,
        yieldText: "8 small pancakes",
        prepMinutes: 5,
        cookMinutes: 10,
        totalMinutes: 15,
        ingredientLines: [
          "2 bananas, very ripe",
          "2 eggs",
          "60 g self-raising flour",
          "1 knob butter, for frying",
        ],
        steps: [
          { text: "Mash the bananas, then whisk in the eggs and flour." },
          { text: "Fry spoonfuls in butter for a minute on each side." },
        ],
        tags: ["breakfast"],
        favorite: false,
        ratings: [{ memberId: ALEX, stars: 5 }],
      },
      {
        id: demoId(10, 5),
        photoId: demoId(9, 5),
        title: "Tomato soup",
        sourceUrl: null,
        servings: 4,
        yieldText: null,
        prepMinutes: 10,
        cookMinutes: 30,
        totalMinutes: 40,
        ingredientLines: [
          "1 kg ripe tomatoes, halved",
          "1 red onion",
          "1 litre vegetable stock",
          "2 tbsp olive oil",
        ],
        steps: [
          { text: "Roast the tomatoes and onion with the oil for 25 minutes." },
          { text: "Blend with the hot stock and season." },
        ],
        tags: ["lunch", "vegetarian"],
        favorite: false,
        ratings: [],
      },
      {
        id: demoId(10, 6),
        photoId: demoId(9, 6),
        title: "Chocolate chip cookies",
        sourceUrl: "https://recipes.example.com/chocolate-chip-cookies",
        servings: 24,
        yieldText: "24 cookies",
        prepMinutes: 15,
        cookMinutes: 12,
        totalMinutes: 27,
        ingredientLines: [
          "225 g butter, softened",
          "300 g light brown sugar",
          "2 eggs",
          "350 g plain flour",
          "1 tsp bicarbonate of soda",
          "300 g chocolate chips",
        ],
        steps: [
          { text: "Cream the butter and sugar, then beat in the eggs.", section: "Dough" },
          { text: "Fold in the flour, bicarb, and chocolate.", section: "Dough" },
          { text: "Bake spoonfuls at 180°C for 10 to 12 minutes.", section: "Bake" },
        ],
        tags: ["baking", "snack"],
        favorite: true,
        ratings: [
          { memberId: SAM, stars: 3 },
          { memberId: LEO, stars: 2 },
        ],
      },
    ],
    // Made it before this week, with notes (MEAL-3); this week's meals count from the plan once their days have passed,
    // the tomato soup too after Monday's lunch. The cookies haven't been made for six weeks, so they're "not made
    // lately" in the recipe box and, as a favourite, the meal editor's Not had lately suggestion (MEAL-7).
    recipeCooks: [
      {
        id: demoId(14, 1),
        recipeId: demoId(10, 1),
        date: today.subtract({ days: 9 }),
        note: "Twenty minutes uncovered at the end for crispy skin.",
        memberId: ALEX,
      },
      {
        id: demoId(14, 2),
        recipeId: demoId(10, 1),
        date: today.subtract({ days: 30 }),
        note: null,
        memberId: SAM,
      },
      {
        id: demoId(14, 3),
        recipeId: demoId(10, 3),
        date: today.subtract({ days: 16 }),
        note: "Two bags of spinach this time; nobody noticed.",
        memberId: SAM,
      },
      {
        id: demoId(14, 4),
        recipeId: demoId(10, 6),
        date: today.subtract({ days: 45 }),
        note: "A double batch for the school bake sale.",
        memberId: ALEX,
      },
    ],
    // This week's meals (the household's week starts on Sunday): a dinner every night, weekend breakfasts, two lunches.
    mealEntries: [
      ...DINNERS.map(([day, recipeId, freeText], index) => ({
        id: demoId(12, index + 1),
        date: weekStart.add({ days: day }),
        slotId: DINNER_SLOT,
        recipeId,
        freeText,
        memberIds: [],
      })),
      {
        id: demoId(12, 8),
        date: weekStart,
        slotId: demoId(11, 1),
        recipeId: demoId(10, 4),
        freeText: null,
        memberIds: [MAYA, LEO],
      },
      {
        id: demoId(12, 9),
        date: weekStart.add({ days: 6 }),
        slotId: demoId(11, 1),
        recipeId: demoId(10, 4),
        freeText: null,
        memberIds: [MAYA, LEO],
      },
      {
        id: demoId(12, 10),
        date: weekStart.add({ days: 1 }),
        slotId: demoId(11, 2),
        recipeId: demoId(10, 5),
        freeText: null,
        memberIds: [ALEX],
      },
      {
        id: demoId(12, 11),
        date: weekStart.add({ days: 3 }),
        slotId: demoId(11, 2),
        recipeId: null,
        freeText: "Sandwiches",
        memberIds: [SAM],
      },
    ],
    // Three grocery items already linked to the recipes they're for: bananas, spinach, and diced tomatoes.
    listItemRecipes: [
      { listItemId: demoId(7, 3), recipeId: demoId(10, 4) },
      { listItemId: demoId(7, 4), recipeId: demoId(10, 3) },
      { listItemId: demoId(7, 11), recipeId: demoId(10, 2) },
    ],
    mealTemplate: {
      id: demoId(13, 1),
      name: "Usual week",
      entries: DINNERS.map(([dayOffset, recipeId, freeText]) => ({
        dayOffset,
        slotId: DINNER_SLOT,
        ...(recipeId === null ? {} : { recipeId }),
        ...(freeText === null ? {} : { freeText }),
        memberIds: [],
      })),
    },
  });
}

/**
 * The demo's products (LST-10), as adding its grocery items and saving its recipes would make them: one per key,
 * named and categorized after the first thing that names it, its grocery items first and then its recipes' lines
 * (in the aisle the starter map gives them). Each grocery item is linked to its own here;
 * other lists' items have none; recipe lines are linked by key when they are seeded. A product's last bought is the
 * latest check of its checked items, as checking each off would have set it.
 *
 * @param plan - The demo, without products.
 * @returns The demo, its grocery items linked, with the products, whose ids are of kind 15.
 */
function withProducts(plan: Omit<DemoPlan, "products">): DemoPlan {
  const products = new Map<string, DemoProduct>();
  const productOf = (text: string, category: Aisle | null): DemoProduct | undefined => {
    const key = productKey(text);
    if (key === "") return undefined;
    const known = products.get(key);
    if (known !== undefined) return known;
    const made = {
      id: demoId(15, products.size + 1),
      name: parseIngredientLine(text).name,
      category,
      key,
      lastBoughtAt: null,
    };
    products.set(key, made);
    return made;
  };
  const lists = plan.lists.map((list) =>
    list.type !== "grocery"
      ? list
      : {
          ...list,
          items: list.items.map((item) => {
            const product = productOf(item.text, item.category);
            return product === undefined ? item : { ...item, productId: product.id };
          }),
        },
  );
  for (const recipe of plan.recipes) {
    for (const line of parseIngredientLines(recipe.ingredientLines)) {
      productOf(line.text, categorize(line.text));
    }
  }
  const bought = new Map<string, Temporal.Instant>();
  for (const item of lists.flatMap((list) => (list.type === "grocery" ? list.items : []))) {
    if (item.productId === undefined || item.checkedAt === null) continue;
    const last = bought.get(item.productId);
    if (last === undefined || Temporal.Instant.compare(item.checkedAt, last) > 0) {
      bought.set(item.productId, item.checkedAt);
    }
  }
  return {
    ...plan,
    lists,
    products: [...products.values()].map((product) => ({
      ...product,
      lastBoughtAt: bought.get(product.id) ?? null,
    })),
  };
}

/** The page a demo comment links to (LST-13), and its preview. */
const LIFE_JACKETS = {
  url: "https://en.wikipedia.org/wiki/Personal_flotation_device",
  title: "Personal flotation device",
  siteName: "Wikipedia",
} as const;

/**
 * The demo's lists: the default Grocery list, filed by aisle with a couple of items already checked; the default
 * To-dos list, dated so the To-dos page shows each of its headings (overdue, today with a time, tomorrow, later in the
 * week, later, and undated); a second to-do list with assignees; and a packing list.
 *
 * @param checkedAt - When the checked items were checked: the evening before.
 * @param today - Today, which the to-dos are dated from.
 * @returns The lists, with ids of kinds 6 and 7, and comments of kind 36.
 */
function demoLists(checkedAt: Temporal.Instant, today: Temporal.PlainDate): DemoList[] {
  let n = 0;
  // The next item's id, in the order written.
  const nextItemId = (): string => {
    n += 1;
    return demoId(7, n);
  };
  type Row = readonly [
    text: string,
    quantity: number | null,
    unit: UnitCode | null,
    category: Aisle | null,
    assigneeId?: string | null,
    checked?: boolean,
  ];
  const items = (rows: readonly Row[]): DemoListItem[] =>
    rows.map(([text, quantity, unit, category, assigneeId = null, checked = false], index) => ({
      id: nextItemId(),
      text,
      quantity,
      unit,
      category,
      assigneeIds: assigneeId === null ? [] : [assigneeId],
      checkedAt: checked ? checkedAt : null,
      sortOrder: index + 1,
    }));
  // A to-do due some days from today (null for none), unchecked, in the order written.
  const dated = (
    text: string,
    day: number | null,
    extra: {
      readonly dueTime?: string;
      readonly assigneeIds?: readonly string[];
      readonly note?: string;
    },
  ): DemoListItem => ({
    id: nextItemId(),
    text,
    quantity: null,
    unit: null,
    category: null,
    assigneeIds: extra.assigneeIds ?? [],
    checkedAt: null,
    sortOrder: n,
    ...(day === null ? {} : { dueDate: today.add({ days: day }) }),
    ...(extra.dueTime === undefined ? {} : { dueTime: extra.dueTime }),
    ...(extra.note === undefined ? {} : { note: extra.note }),
  });
  // What the family said about the lake trip's things (LST-13), by the item's text.
  const threads: Readonly<Record<string, readonly DemoComment[]>> = {
    Tent: [
      {
        id: demoId(36, 1),
        memberId: SAM,
        text: "The green one still leaks. Could we borrow Grandma's?",
        createdAt: checkedAt,
      },
      {
        id: demoId(36, 2),
        memberId: ALEX,
        text: "Asked her. She's bringing it on Friday.",
        createdAt: checkedAt.add({ minutes: 20 }),
      },
    ],
    "Life jackets": [
      {
        id: demoId(36, 3),
        memberId: ALEX,
        text: `Leo needs a child's size. How to tell which: ${LIFE_JACKETS.url}`,
        createdAt: checkedAt.add({ minutes: 5 }),
        link: LIFE_JACKETS,
      },
    ],
  };
  return [
    {
      id: demoId(6, 1),
      name: "Grocery",
      color: "lime",
      icon: "🛒",
      type: "grocery",
      isDefaultGrocery: true,
      sortOrder: 0,
      items: items([
        ["Milk", 1, "gallon", "dairy_eggs"],
        ["Eggs", 12, null, "dairy_eggs"],
        ["Bananas", 6, null, "produce"],
        ["Spinach", 1, "bag", "produce"],
        ["Avocados", 3, null, "produce"],
        ["Sourdough bread", 1, null, "bakery"],
        ["Chicken thighs", 2, "lb", "meat_seafood"],
        ["Cheddar", 8, "oz", "dairy_eggs"],
        ["Frozen peas", 1, "bag", "frozen"],
        ["Pasta", 2, "box", "pantry"],
        ["Diced tomatoes", 2, "can", "canned"],
        ["Coffee", 1, "bag", "beverages"],
        ["Dish soap", 1, "bottle", "household"],
        ["Dog food", 1, "bag", "pets"],
        ["Apples", 4, null, "produce", null, true],
        ["Yogurt", 2, null, "dairy_eggs", null, true],
      ]),
    },
    {
      id: demoId(6, 4),
      name: "To-dos",
      color: "sky",
      icon: "✅",
      type: "todo",
      isDefaultGrocery: false,
      sortOrder: 1,
      items: [
        dated("Call the plumber", -2, { assigneeIds: [ALEX], note: "Ask about the boiler too" }),
        dated("Pick up the dry cleaning", 0, { dueTime: "17:30", assigneeIds: [SAM] }),
        dated("Book the dentist", 0, {}),
        dated("Return the library books", 1, { assigneeIds: [MAYA] }),
        dated("Renew the car insurance", 4, { assigneeIds: [ALEX], note: "Compare quotes first" }),
        // For two people (LST-8): under each of them wherever to-dos go by person. Sam's id sorts first, so a browser
        // still on a bundle from before #619, which shows one person, shows Sam, as before.
        dated("Plan Leo's party", 12, { assigneeIds: [SAM, MAYA] }),
        dated("Sort the photo albums", null, {}),
      ],
    },
    {
      id: demoId(6, 2),
      name: "Weekend jobs",
      color: "coral",
      icon: "🧹",
      type: "todo",
      isDefaultGrocery: false,
      sortOrder: 2,
      items: items([
        ["Mow the lawn", null, null, null, SAM],
        ["Clean out the garage", null, null, null, ALEX],
        ["Fix Leo's bike", null, null, null, ALEX],
        ["Tidy bedroom", null, null, null, MAYA],
        ["Feed the fish", null, null, null, LEO, true],
      ]),
    },
    {
      id: demoId(6, 3),
      name: "Lake trip",
      color: "teal",
      icon: "🏕️",
      type: "generic",
      isDefaultGrocery: false,
      sortOrder: 3,
      items: items([
        ["Tent", null, null, null],
        ["Sleeping bags", 4, null, null],
        ["Sunscreen", null, null, null],
        ["Fishing rods", 2, null, null],
        ["Life jackets", 4, null, null],
        ["Snacks for the car", null, null, null],
      ]).map((item) => ({ ...item, comments: threads[item.text] ?? [] })),
    },
  ];
}
