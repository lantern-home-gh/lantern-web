// plan.test.ts: the demo plan is the same for the same day, places everything relative to that day, covers the shapes
// the calendar must draw, and passes the event checks the database enforces.

// It also keeps the app's own rules, so the demo never contradicts itself: the ledger matches the chores and habit it
// credits, nothing is done before its time, products were bought when their items were checked, and its recipes merge
// into its grocery items.

import {
  Temporal,
  aisleSchema,
  habitStreak,
  listIconSchema,
  parseIngredientLines,
  planMerge,
  productKey,
  startOfWeek,
  unitCodeSchema,
} from "@app/shared";
import { describe, expect, it } from "vitest";
import { assertEventShape } from "../calendar/validate";
import { DEMO_TIME_ZONE, demoPlan } from "./plan";

const TODAY = Temporal.PlainDate.from("2031-03-12");

describe("demoPlan", () => {
  it("is the same for the same day, and moves with the day", () => {
    const plan = demoPlan(TODAY);
    expect(demoPlan(TODAY)).toEqual(plan);
    const later = demoPlan(TODAY.add({ days: 7 }));
    expect(later.events.map((event) => event.id)).toEqual(plan.events.map((event) => event.id));
    const dentist = (p: typeof plan) => p.events.find((event) => event.title === "Dentist: Maya");
    const [a, b] = [dentist(plan)?.when, dentist(later)?.when];
    if (a?.allDay !== false || b?.allDay !== false) throw new Error("The dentist is timed.");
    expect(a.start.until(b.start).total("days")).toBe(7);
  });

  it("has valid, unique ids and events the database accepts", () => {
    const plan = demoPlan(TODAY);
    const ids = [plan.household.id, ...plan.members, ...plan.calendars, ...plan.events].map(
      (row) => (typeof row === "string" ? row : row.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    for (const event of plan.events) {
      expect(() => {
        assertEventShape({ when: event.when, rrule: event.rrule, recurrenceId: null, exdates: [] });
      }, event.title).not.toThrow();
    }
    const memberIds = new Set(plan.members.map((member) => member.id));
    const calendarIds = new Set(plan.calendars.map((calendar) => calendar.id));
    for (const event of plan.events) {
      expect(calendarIds.has(event.calendarId)).toBe(true);
      for (const id of event.memberIds ?? []) expect(memberIds.has(id)).toBe(true);
    }
  });

  // LST-1, LST-2: the board, the aisle grouping, and the item mappers read these as written, so a bad code would show
  // as no unit or no aisle.
  it("has lists with unique v7 ids, one default Grocery list, and items with known units and aisles", () => {
    const { lists, members } = demoPlan(TODAY);
    const ids = [...lists, ...lists.flatMap((list) => list.items)].map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(lists.filter((list) => list.isDefaultGrocery).map((list) => list.type)).toEqual([
      "grocery",
    ]);
    const memberIds = new Set(members.map((member) => member.id));
    for (const [item, type] of lists.flatMap((list) =>
      list.items.map((row) => [row, list.type] as const),
    )) {
      if (item.unit !== null) {
        expect(unitCodeSchema.safeParse(item.unit).success, item.text).toBe(true);
      }
      if (item.category !== null) {
        expect(aisleSchema.safeParse(item.category).success, item.text).toBe(true);
      }
      for (const id of item.assigneeIds) expect(memberIds.has(id), item.text).toBe(true);
      for (const comment of item.comments ?? []) {
        expect(memberIds.has(comment.memberId), comment.text).toBe(true);
      }
      // Several people only on a to-do, as the item writes allow (LST-8).
      if (type !== "todo") expect(item.assigneeIds.length, item.text).toBeLessThan(2);
      expect(
        listIconSchema.safeParse(lists.find((list) => list.items.includes(item))?.icon).success,
      ).toBe(true);
    }
  });

  // LST-10: the demo's grocery items and recipe lines name products, one per key, as adding and saving them would.
  it("gives each grocery item and recipe line a product, one per name, and no other list's item", () => {
    const { lists, products, recipes } = demoPlan(TODAY);
    const grocery = lists.find((list) => list.isDefaultGrocery);
    expect(grocery?.items.every((item) => item.productId !== undefined)).toBe(true);
    expect(new Set(products.map((product) => product.key)).size).toBe(products.length);
    const keys = new Set(products.map((product) => product.key));
    const lines = recipes.flatMap((recipe) => parseIngredientLines(recipe.ingredientLines));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((line) => !keys.has(productKey(line.text)))).toEqual([]);
    const others = lists.filter((list) => list.type !== "grocery").flatMap((list) => list.items);
    expect(others.some((item) => item.productId !== undefined)).toBe(false);
    expect(products.find((product) => product.name === "Milk")).toMatchObject({
      key: "milk",
      category: "dairy_eggs",
    });
  });

  // LST-8: the To-dos page groups by due day, so the demo dates its to-dos to give each heading one.
  it("dates the To-dos list's to-dos from today: overdue, today with a time, tomorrow, the week, later, and none", () => {
    const todos = demoPlan(TODAY).lists.find((list) => list.name === "To-dos");
    expect(todos).toMatchObject({ type: "todo", icon: "✅" });
    const days = (todos?.items ?? []).map((item) =>
      item.dueDate === undefined ? null : TODAY.until(item.dueDate).days,
    );
    expect(days).toEqual([-2, 0, 0, 1, 4, 12, null]);
    expect(
      todos?.items.filter((item) => item.dueTime !== undefined).map((item) => item.dueTime),
    ).toEqual(["17:30"]);
  });

  it("covers recurring, all-day, multi-day, overlapping, and midnight-crossing events", () => {
    const { events } = demoPlan(TODAY);
    expect(events.filter((event) => event.rrule !== null).length).toBeGreaterThanOrEqual(4);
    const allDay = events.flatMap((event) => (event.when.allDay ? [event.when] : []));
    expect(allDay.some((when) => when.startDate.until(when.endDate).days > 1)).toBe(true);
    const timed = events.flatMap((event) => (event.when.allDay ? [] : [event.when]));
    const local = (instant: Temporal.Instant) => instant.toZonedDateTimeISO(DEMO_TIME_ZONE);
    expect(
      timed.some((when) => !local(when.start).toPlainDate().equals(local(when.end).toPlainDate())),
    ).toBe(true);
    const today = timed.filter((when) => local(when.start).toPlainDate().equals(TODAY));
    const overlapping = today.some((a) =>
      today.some(
        (b) =>
          a !== b &&
          Temporal.Instant.compare(a.start, b.end) < 0 &&
          Temporal.Instant.compare(b.start, a.end) < 0,
      ),
    );
    expect(overlapping).toBe(true);
  });

  // The browser demo seeds the household in the visitor's zone, so its family keeps the same wall-clock day (#1388).
  it("places the household and its times in the zone it's given, at the same wall-clock times", () => {
    const zone = "Asia/Tokyo";
    const plan = demoPlan(TODAY, zone);
    expect(plan.household.timezone).toBe(zone);
    const clock = (p: typeof plan, tz: string) =>
      p.events.flatMap((event) =>
        event.when.allDay
          ? []
          : [
              {
                tzid: event.when.tzid,
                start: event.when.start.toZonedDateTimeISO(tz).toPlainDateTime().toString(),
              },
            ],
      );
    const here = clock(plan, zone);
    expect(here.every((when) => when.tzid === zone)).toBe(true);
    expect(here.map((when) => when.start)).toEqual(
      clock(demoPlan(TODAY), DEMO_TIME_ZONE).map((when) => when.start),
    );
    const dentist = plan.events.find((event) => event.title === "Dentist: Maya")?.when;
    if (dentist?.allDay !== false) throw new Error("The dentist is timed.");
    expect(dentist.start.toZonedDateTimeISO(zone).toPlainDateTime().toString()).toBe(
      `${TODAY.toString()}T10:00:00`,
    );
  });

  it("gives Maya a birthday in two days, so the week shows one, and keeps it valid on February 29", () => {
    const maya = (day: Temporal.PlainDate) =>
      demoPlan(day).members.find((member) => member.name === "Maya");
    const birthday = maya(TODAY)?.birthday;
    expect(birthday?.toPlainMonthDay().equals(TODAY.add({ days: 2 }).toPlainMonthDay())).toBe(true);
    // Two days after 2028-02-27 is the 29th; nine years earlier has no 29th, so it lands on the 28th.
    expect(maya(Temporal.PlainDate.from("2028-02-27"))?.birthday?.toString()).toBe("2019-02-28");
  });

  it("gives every demo recipe its own placeholder photo id", () => {
    const { recipes } = demoPlan(TODAY);
    expect(recipes).toHaveLength(6);
    const ids = recipes.map((recipe) => recipe.photoId);
    for (const id of ids)
    // Kind 9 in the id's fourth group, and a valid UUIDv7, so its media keys parse.
    {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-8009-[0-9a-f]{12}$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the demo's own rules", () => {
  /**
   * Who a member id is in the plan, by name, for readable expectations.
   *
   * @param plan - The plan.
   * @param id - A member id.
   * @returns Their name.
   */
  const nameOf = (plan: ReturnType<typeof demoPlan>, id: string) =>
    plan.members.find((member) => member.id === id)?.name;

  // #1379, #1400: the logs were the last 14 days' weekdays, so from Tuesday to Friday the week before last fell short
  // and the promised two weeks' streak read one.
  it("RWD-6: gives Maya's reading a streak of two weeks or more whichever day it's seeded, today left to log", () => {
    for (let back = 0; back < 7; back += 1) {
      const day = TODAY.subtract({ days: back });
      const plan = demoPlan(day);
      const [reading] = plan.habits;
      if (reading === undefined) throw new Error("The demo has a habit.");
      const rule = {
        period: reading.period,
        target: reading.target,
        weekStart: plan.household.weekStart,
      };
      const logs = reading.logged.map((date) => ({ date, count: 1 }));
      expect(habitStreak(logs, rule, day).current, day.toString()).toBeGreaterThanOrEqual(2);
      expect(reading.logged.every((date) => Temporal.PlainDate.compare(date, day) < 0)).toBe(true);
    }
  });

  // #1400: without them, a seeded day's log had earned nothing, so unticking it took nothing back and ticking it again
  // paid a star twice.
  it("RWD-6: credits each logged day's points under the reference logging it would have, and nothing more", () => {
    const plan = demoPlan(TODAY);
    const habitEntries = plan.pointEntries.filter((entry) => entry.refType === "habit_log");
    const expected = plan.habits.flatMap((habit) =>
      habit.logged.map((date) => ({
        memberId: habit.memberId,
        delta: habit.points,
        reason: "habit",
        refId: `${habit.id}/${date.toString()}`,
      })),
    );
    expect(expected.length).toBeGreaterThanOrEqual(10);
    expect(
      habitEntries.map(({ memberId, delta, reason, refId }) => ({
        memberId,
        delta,
        reason,
        refId,
      })),
    ).toEqual(expected);
  });

  // #1379, #1400: the entries had no time, so the starting balances counted as stars earned this week in the recap,
  // which then disagreed with History.
  it("RWD-7: dates the starting balances before this week and each chore's points at its completion", () => {
    const plan = demoPlan(TODAY);
    const zone = plan.household.timezone;
    const start = startOfWeek(TODAY, plan.household.weekStart);
    const from = start.toZonedDateTime(zone).toInstant();
    const until = start.add({ weeks: 1 }).toZonedDateTime(zone).toInstant();
    const thisWeek = plan.pointEntries.filter(
      (entry) =>
        Temporal.Instant.compare(entry.createdAt, from) >= 0 &&
        Temporal.Instant.compare(entry.createdAt, until) < 0,
    );
    // The recap counts every entry of the week but spending, of which the demo has none; History only chores' and
    // routines'. They differ by the week's habit stars alone, never by a starting balance.
    const sum = (entries: typeof thisWeek) =>
      entries.reduce((total, entry) => total + entry.delta, 0);
    const recap = sum(thisWeek);
    const history = sum(thisWeek.filter((entry) => entry.reason === "chore"));
    const habits = sum(thisWeek.filter((entry) => entry.reason === "habit"));
    expect(recap).toBe(history + habits);
    const adjustments = plan.pointEntries.filter((entry) => entry.reason === "adjustment");
    expect(adjustments.map((entry) => nameOf(plan, entry.memberId))).toEqual(["Maya", "Leo"]);
    for (const entry of adjustments) {
      expect(Temporal.Instant.compare(entry.createdAt, from)).toBeLessThan(0);
      // Before every other entry: they're the balances from before Lantern.
      for (const other of plan.pointEntries.filter((row) => row.reason !== "adjustment")) {
        expect(Temporal.Instant.compare(entry.createdAt, other.createdAt)).toBeLessThan(0);
      }
    }
    expect(plan.choreCompletions).toHaveLength(2);
    for (const completion of plan.choreCompletions) {
      const chore = plan.chores.find((row) => row.id === completion.choreId);
      const key = `${completion.date.toString()}${completion.time === null ? "" : `T${completion.time}`}`;
      const credited = plan.pointEntries.filter(
        (entry) =>
          entry.refType === "chore_occurrence" && entry.refId === `${completion.choreId}/${key}`,
      );
      expect(credited).toMatchObject([
        { memberId: completion.memberId, delta: chore?.points, reason: "chore" },
      ]);
      expect(credited[0]?.createdAt.equals(completion.completedAt)).toBe(true);
    }
  });

  // #1379: this morning's completions were fixed at 07:15 and 07:42, so a seed before then (a reset at dawn, or the
  // browser demo opened early in a visitor's zone) showed chores done in the future.
  it("SET-3: leaves out this morning's chores and their points until they're done", () => {
    for (const zone of [DEMO_TIME_ZONE, "Europe/Berlin"]) {
      const at = (time: string) =>
        TODAY.toZonedDateTime({ timeZone: zone, plainTime: time }).toInstant();
      const done = (now: Temporal.Instant) => {
        const plan = demoPlan(TODAY, zone, now);
        for (const row of [
          ...plan.choreCompletions.map((completion) => completion.completedAt),
          ...plan.pointEntries.map((entry) => entry.createdAt),
        ]) {
          expect(Temporal.Instant.compare(row, now)).toBeLessThanOrEqual(0);
        }
        return {
          chores: plan.choreCompletions.map((completion) => nameOf(plan, completion.memberId)),
          points: plan.pointEntries
            .filter((entry) => entry.reason === "chore")
            .map((entry) => [nameOf(plan, entry.memberId), entry.delta]),
        };
      };
      expect(done(at("05:00")), zone).toEqual({ chores: [], points: [] });
      expect(done(at("07:30")), zone).toEqual({ chores: ["Maya"], points: [["Maya", 2]] });
      expect(done(at("12:00")), zone).toEqual({
        chores: ["Sam", "Maya"],
        points: [
          ["Sam", 1],
          ["Maya", 2],
        ],
      });
    }
  });

  // #1400: products were made without a last bought, so the checked Apples and Yogurt read "Never bought".
  it("LST-10: gives a checked grocery item's product its last bought, and no other product one", () => {
    const { lists, products } = demoPlan(TODAY);
    const grocery = lists.filter((list) => list.type === "grocery").flatMap((list) => list.items);
    for (const product of products) {
      const checks = grocery.flatMap((item) =>
        item.productId === product.id && item.checkedAt !== null ? [item.checkedAt] : [],
      );
      const latest = checks.sort((a, b) => Temporal.Instant.compare(a, b)).at(-1) ?? null;
      expect(product.lastBoughtAt, product.name).toEqual(latest);
    }
    expect(
      products
        .filter((product) => product.lastBoughtAt !== null)
        .map((product) => product.name)
        .sort(),
    ).toEqual(["Apples", "Yogurt"]);
  });

  // #1400: the items linked to recipes named other products than the recipes' lines, or a count unit their grams never
  // add to, so adding the recipe put a second item "from" it beside the first.
  it("MEAL-4: merges each recipe's lines into the grocery items linked to it", () => {
    const { lists, recipes, products, listItemRecipes, household } = demoPlan(TODAY);
    const grocery = lists.find((list) => list.isDefaultGrocery);
    const productIds = new Map(products.map((product) => [product.key, product.id]));
    const unchecked = (grocery?.items ?? [])
      .filter((item) => item.checkedAt === null)
      .map((item) => ({ ...item, productId: item.productId ?? null }));
    expect(listItemRecipes).toHaveLength(3);
    for (const link of listItemRecipes) {
      const recipe = recipes.find((row) => row.id === link.recipeId);
      const lines = parseIngredientLines(recipe?.ingredientLines ?? [])
        .filter((line) => line.name.trim() !== "")
        .map((line) => ({
          name: line.name,
          qty: line.qty,
          unit: line.unit,
          refs: [link.recipeId],
          productId: productIds.get(productKey(line.text)) ?? null,
        }));
      const merge = planMerge(unchecked, lines, {
        system: household.units === "imperial" ? "imperial" : "metric",
      });
      expect(
        merge.updates.map((update) => update.id),
        recipe?.title,
      ).toContain(link.listItemId);
    }
  });

  // #1400: the only favourites were both planned this week, so the meal editor's Not had lately row never showed.
  it("MEAL-7: has a favourite not had in three weeks whichever day it's seeded: the cookies", () => {
    for (let back = 0; back < 7; back += 1) {
      const day = TODAY.subtract({ days: back });
      const { recipes, recipeCooks, mealEntries } = demoPlan(day);
      // A recipe's last made is the last day it was planned before today, or marked made (recipeHistories).
      const days = (id: string) => [
        ...recipeCooks.filter((cook) => cook.recipeId === id).map((cook) => cook.date),
        ...mealEntries
          .filter(
            (entry) => entry.recipeId === id && Temporal.PlainDate.compare(entry.date, day) < 0,
          )
          .map((entry) => entry.date),
      ];
      const since = day.subtract({ weeks: 3 });
      const notHadLately = recipes
        .filter(
          (recipe) =>
            recipe.favorite &&
            days(recipe.id).every((date) => Temporal.PlainDate.compare(date, since) <= 0),
        )
        .map((recipe) => recipe.title);
      expect(notHadLately, day.toString()).toContain("Chocolate chip cookies");
    }
  });
});
