// seed.int.test.ts: the demo seed against a real database: it loads into an empty database, with each recipe's
// placeholder photo on disk, and refuses a non-empty one.

// Writing the same plan twice leaves one copy of each row (idempotent per id); two seeds make different admin
// passwords, each logged exactly once, and signing in with it works; a seed given a zone lives in it; production never
// seeds. The seeded household reads as the app's own rules say it should: its recap, History, habit, products, grocery
// list, and suggestions agree with one another.

import { stat } from "node:fs/promises";
import { Temporal, nowInstant } from "@app/shared";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../auth/auth";
import { listOccurrences } from "../calendar/events";
import { choreHistory } from "../chores/history";
import { getDb } from "../db";
import { toInstant } from "../db/dates";
import { ConflictError } from "../errors";
import { resolvePhotoPath } from "../files/photos";
import { listHabits } from "../habits/habits";
import { logHabit } from "../habits/logs";
import { getHouseholdSettings } from "../household/household";
import { listRecipes } from "../meals/recipes";
import { addMealsToGrocery } from "../meals/to-grocery";
import { balanceOf } from "../points/ledger";
import type { Principal } from "../principal";
import { weeklyRecap } from "../recap/recap";
import { DEMO_TIME_ZONE, demoPlan } from "./plan";
import { seedDemo, seedDemoIfEmpty, writeDemo } from "./seed";

const db = getDb();
const auth = createAuth(db, {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
});
const TODAY = Temporal.PlainDate.from("2031-03-12");

/**
 * A logger that keeps its lines, so a test can count where the password appears.
 *
 * @returns The logger and its lines.
 */
function capture() {
  const lines: string[] = [];
  const logger = pino({ level: "info" }, { write: (line: string) => lines.push(line) });
  return { logger, lines };
}

/**
 * Empties every app table, as Reset to demo does, so a test can seed again: naming only some left rows no member or
 * household references (products, chores) to a later seed, whose inserts skip ids that exist.
 */
async function empty(): Promise<void> {
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.map(({ name }) => `"public"."${name.replaceAll('"', '""')}"`).join(", ")} CASCADE`,
  );
}

afterAll(async () => {
  await db.$disconnect();
});

// Seeding draws every demo photo and hashes two logins: slower than a unit of work on CI (#637).
describe("seedDemo", { timeout: 30_000 }, () => {
  it("loads into an empty database, and refuses one that has a household", async () => {
    const { logger } = capture();
    const result = await seedDemo(db, { auth, today: TODAY, logger });
    const plan = demoPlan(TODAY);
    expect(await db.member.count()).toBe(plan.members.length);
    expect(await db.calendar.count()).toBe(plan.calendars.length);
    expect(await db.event.count()).toBe(plan.events.length);
    expect(result.events).toBe(plan.events.length);
    expect(await db.auditLog.count({ where: { action: "household.seed" } })).toBe(1);
    // MEAL-3: every recipe has its placeholder photo, rows and files.
    const recipes = await db.recipe.findMany({ include: { photo: true } });
    expect(recipes).toHaveLength(plan.recipes.length);
    for (const recipe of recipes) {
      expect(recipe.photo).toMatchObject({
        source: "recipe",
        storage: "local",
        width: 1600,
        height: 1200,
      });
      for (const key of [recipe.photo?.displayKey ?? "", recipe.photo?.thumbKey ?? ""]) {
        expect((await stat(resolvePhotoPath(key))).size).toBeGreaterThan(0);
      }
    }

    // PHO-5, SET-3: the library's photos, rows and files, and its albums, as an
    // earlier Immich sync would have left them: Immich photos with asset ids, each in a chosen album.
    const library = await db.photo.findMany({
      where: { source: "immich" },
      include: { albums: true },
    });
    expect(library).toHaveLength(12);
    for (const photo of library) {
      expect((await stat(resolvePhotoPath(photo.thumbKey))).size).toBeGreaterThan(0);
      expect(photo.sourceRef).not.toBeNull();
      // Its file is the only copy, whatever its source says.
      expect(photo.storage).toBe("local");
      expect(photo.albums.length).toBeGreaterThan(0);
    }
    const recent = new Date("2031-02-10T00:00:00Z");
    expect(await db.photo.count({ where: { source: "immich", createdAt: { gte: recent } } })).toBe(
      5,
    );
    const albums = await db.album.findMany({
      include: { photos: true },
      orderBy: { name: "asc" },
    });
    expect(albums.map((album) => [album.name, album.photos.length])).toEqual([
      ["Around the house", 4],
      ["Camping trip", 4],
      ["For Grandma Rose", 4],
    ]);
    expect(albums.every((album) => album.immichAlbumId !== null)).toBe(true);
    // LST-8: one demo to-do is for two people, each a row of the join; the others for one or no one.
    const party = await db.listItem.findFirstOrThrow({
      where: { text: "Plan Leo's party" },
      include: { assignees: { include: { member: { select: { name: true } } } } },
    });
    expect(party.assignees.map((link) => link.member.name).sort()).toEqual(["Maya", "Sam"]);
    expect(await db.listItemAssignee.count()).toBe(
      plan.lists.flatMap((list) => list.items).reduce((n, row) => n + row.assigneeIds.length, 0),
    );

    // APP-5: Grandma Rose has a login of her own.
    const rose = await db.member.findFirstOrThrow({ where: { role: "contributor" } });
    expect(rose.userId).not.toBeNull();
    expect(result.contributorEmail).toBe("rose@example.com");

    await expect(seedDemo(db, { auth, today: TODAY, logger })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(await db.member.count()).toBe(plan.members.length);
    expect(await db.user.count()).toBe(2);
  });

  it("is idempotent per id: writing the plan again adds nothing", async () => {
    const plan = demoPlan(TODAY);
    const user = await db.user.findFirstOrThrow({ where: { email: "alex@example.com" } });
    const counts = async () => [
      await db.household.count(),
      await db.member.count(),
      await db.calendarDefaultMember.count(),
      await db.event.count(),
      await db.eventMember.count(),
      await db.memberRule.count(),
      await db.memberRuleMember.count(),
      await db.countdown.count(),
      await db.countdownMember.count(),
      await db.listItemAssignee.count(),
      await db.recipe.count(),
      await db.photo.count(),
    ];
    const before = await counts();
    const photoIds = new Map(plan.recipes.map((recipe) => [recipe.photoId, 1000] as const));
    await db.$transaction((tx) => writeDemo(tx, plan, user.id, "unused", photoIds));
    expect(await counts()).toEqual(before);
  });

  it("makes a different password on every seed, logs it once, and signs in with it", async () => {
    const passwords: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      await empty();
      const { logger, lines } = capture();
      const result = await seedDemo(db, { auth, today: TODAY, logger });
      passwords.push(result.password);
      expect(lines.join("").split(result.password)).toHaveLength(2);
      expect(lines.join("").split(result.contributorPassword)).toHaveLength(2);
      expect(result.pin).toMatch(/^\d{4}$/);
      const signedIn = await auth.api.signInEmail({
        body: { email: result.email, password: result.password },
      });
      expect(signedIn.token).toEqual(expect.any(String));
      const roseSignedIn = await auth.api.signInEmail({
        body: { email: result.contributorEmail, password: result.contributorPassword },
      });
      expect(roseSignedIn.token).toEqual(expect.any(String));
      // Events land on the same days for the same today: the plan, not the password, decides them.
      const dentist = await db.event.findFirstOrThrow({ where: { title: "Dentist: Maya" } });
      expect(dentist.id).toBe(demoPlan(TODAY).events.find((e) => e.title === "Dentist: Maya")?.id);
    }
    expect(passwords[0]).not.toBe(passwords[1]);
  });
});

describe("the seeded week", { timeout: 30_000 }, () => {
  it("expands into a full week: the series, the overlapping pair, the overnight flight, and Maya's birthday", async () => {
    await empty();
    const { logger } = capture();
    await seedDemo(db, { auth, today: TODAY, logger });
    const admin = await db.member.findFirstOrThrow({ where: { role: "admin" } });
    const zone = (await db.household.findFirstOrThrow()).timezone;
    const start = TODAY.toZonedDateTime({ timeZone: zone }).toInstant();
    const occurrences = await listOccurrences(
      db,
      { kind: "user", userId: admin.userId ?? "", memberId: admin.id, role: "admin" },
      { start, end: start.add({ hours: 24 * 7 }) },
    );
    const titles = occurrences.map((occurrence) => occurrence.title);
    // Five school days of drop-off (the week starts today, so count those that fall in it).
    expect(titles.filter((title) => title === "School drop-off").length).toBeGreaterThanOrEqual(4);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Soccer practice",
        "Dentist: Maya",
        "Call with the plumber",
        "Red-eye flight home",
        "Grandma Rose visiting",
        "Maya",
      ]),
    );
    expect(occurrences.find((occurrence) => occurrence.title === "Maya")?.source).toBe("birthday");
  });
});

describe("a seed in another zone", { timeout: 30_000 }, () => {
  // The browser demo seeds the household in the visitor's zone (#1388), so its today and the family's wall-clock times
  // are the visitor's: today is that zone's when none is given, and the 10 AM dentist is 10 AM there.
  it("SITE-6: keeps the household, its today, and its times in the zone it's given", async () => {
    await empty();
    const { logger } = capture();
    const zone = "Asia/Tokyo";
    await seedDemo(db, { auth, timeZone: zone, logger });
    const today = Temporal.Now.plainDateISO(zone);
    expect((await db.household.findFirstOrThrow()).timezone).toBe(zone);
    const dentist = await db.event.findFirstOrThrow({ where: { title: "Dentist: Maya" } });
    expect(dentist.tzid).toBe(zone);
    const start = Temporal.Instant.fromEpochMilliseconds(dentist.startAt?.getTime() ?? 0);
    expect(start.toZonedDateTimeISO(zone).toPlainDateTime().toString()).toBe(
      `${today.toString()}T10:00:00`,
    );
  });
});

describe("seedDemoIfEmpty", { timeout: 30_000 }, () => {
  it("does nothing in production or when a household exists, and seeds an empty non-production database", async () => {
    await empty();
    const { logger } = capture();
    expect(
      await seedDemoIfEmpty(db, {
        env: { ...process.env, APP_ENV: "prod" },
        auth,
        today: TODAY,
        logger,
      }),
    ).toBeNull();
    expect(
      await seedDemoIfEmpty(db, {
        env: { ...process.env, APP_ENV: undefined },
        auth,
        today: TODAY,
        logger,
      }),
    ).toBeNull();
    expect(await db.household.count()).toBe(0);

    expect(
      await seedDemoIfEmpty(db, {
        env: { ...process.env, APP_ENV: "dev" },
        auth,
        today: TODAY,
        logger,
      }),
    ).not.toBeNull();
    expect(
      await seedDemoIfEmpty(db, {
        env: { ...process.env, APP_ENV: "dev" },
        auth,
        today: TODAY,
        logger,
      }),
    ).toBeNull();
    expect(await db.household.count()).toBe(1);
  });
});

describe("the seeded household's own rules", { timeout: 30_000 }, () => {
  // Seeded for the real clock, since the recap, History, habits, and recipes all read today from it.
  const now = nowInstant();
  const today = now.toZonedDateTimeISO(DEMO_TIME_ZONE).toPlainDate();
  const plan = demoPlan(today, DEMO_TIME_ZONE, now);
  let admin: Principal;

  beforeAll(async () => {
    await empty();
    await seedDemo(db, { auth, now, logger: capture().logger });
    const member = await db.member.findFirstOrThrow({ where: { role: "admin" } });
    admin = { kind: "user", userId: member.userId ?? "", memberId: member.id, role: "admin" };
  }, 30_000);

  // #1379, #1400: the starting balances were stamped at the seed, so the recap counted them as this week's stars.
  it("RWD-7: earns this week in the recap what History says, and the week's habit stars", async () => {
    const recap = await weeklyRecap(db, admin);
    const history = await choreHistory(db, admin, recap.start, recap.end);
    const from = recap.start.toZonedDateTime(DEMO_TIME_ZONE).toInstant();
    const habitStars = (memberId: string) =>
      plan.pointEntries
        .filter(
          (entry) =>
            entry.memberId === memberId &&
            entry.reason === "habit" &&
            Temporal.Instant.compare(entry.createdAt, from) >= 0,
        )
        .reduce((sum, entry) => sum + entry.delta, 0);
    expect(recap.members.length).toBeGreaterThan(0);
    for (const member of recap.members) {
      const chores = history.members.find((row) => row.memberId === member.memberId);
      expect(member.earned, member.memberId).toBe(
        (chores?.points ?? 0) + habitStars(member.memberId),
      );
    }
  });

  // #1379, #1400: the streak read one week from Tuesday to Friday, and a seeded day's log had earned nothing, so
  // unticking it took nothing back and ticking it again paid a star twice.
  it("RWD-6: reads Maya's streak as two weeks, and a seeded day's log as the star it earned", async () => {
    const [reading] = await listHabits(db, admin);
    if (reading === undefined) throw new Error("The demo has a habit.");
    expect(reading.streak.current).toBeGreaterThanOrEqual(2);
    const day = plan.habits[0]?.logged.at(-1);
    if (day === undefined) throw new Error("The demo's habit has logs.");
    const balance = async () => (await balanceOf(db, admin, reading.memberId)).balance;
    const before = await balance();
    await logHabit(db, admin, reading.id, day.toString(), 0);
    expect(await balance()).toBe(before - reading.points);
    await logHabit(db, admin, reading.id, day.toString(), 1);
    expect(await balance()).toBe(before);
  });

  // #1400: the checked Apples and Yogurt read "Never bought".
  it("LST-10: bought the checked grocery items' products when they were checked", async () => {
    const checked = await db.listItem.findMany({
      where: { checked: true, list: { type: "grocery" } },
      include: { product: true },
      orderBy: { text: "asc" },
    });
    expect(checked.map((item) => item.text)).toEqual(["Apples", "Yogurt"]);
    for (const item of checked) {
      expect(item.product?.lastBoughtAt?.getTime(), item.text).toBe(item.checkedAt?.getTime());
    }
  });

  // #1400: the only favourites were both planned this week.
  it("MEAL-7: offers the cookies as a favourite not had lately", async () => {
    const { mealSuggestionWeeks } = await getHouseholdSettings(db);
    const since = today.subtract({ weeks: mealSuggestionWeeks });
    const offered = (await listRecipes(db, admin))
      .filter(
        (recipe) =>
          recipe.favorite &&
          (recipe.lastMadeOn === null || Temporal.PlainDate.compare(recipe.lastMadeOn, since) <= 0),
      )
      .map((recipe) => recipe.title);
    expect(offered).toContain("Chocolate chip cookies");
  });

  // #1804: a few recipes are rated by two or three members, so the box and a recipe show the household's average.
  it("MEAL-3: rates recipes by two or three members each, the box showing their average", async () => {
    const box = await listRecipes(db, admin);
    const rated = box.filter((recipe) => recipe.ratingSummary.count >= 2);
    expect(rated.length).toBeGreaterThanOrEqual(3);
    for (const recipe of rated) {
      expect(recipe.ratingSummary.count).toBeLessThanOrEqual(3);
      expect(recipe.ratingSummary.average).not.toBeNull();
    }
    // The roast chicken: Alex 5, Sam 4, Maya 5, to one decimal.
    const roast = box.find((recipe) => recipe.title === "Lemon roast chicken");
    expect(roast?.ratingSummary).toMatchObject({ average: 4.7, count: 3 });
  });

  // #1400: adding a linked recipe put a second Bananas, Spinach, or tomatoes item "from" it beside the first.
  it("MEAL-4: adds each linked recipe into the grocery item linked to it", async () => {
    for (const link of plan.listItemRecipes) {
      const item = await db.listItem.findUniqueOrThrow({ where: { id: link.listItemId } });
      const result = await addMealsToGrocery(db, admin, {
        source: { kind: "recipe", recipeId: link.recipeId },
      });
      expect(result.itemIds).toContain(item.id);
      const after = await db.listItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(after.quantity ?? 0, item.text).toBeGreaterThan(item.quantity ?? 0);
      expect(
        await db.listItem.count({
          where: {
            listId: item.listId,
            productId: item.productId,
            checked: false,
            deletedAt: null,
          },
        }),
        item.text,
      ).toBe(1);
    }
  });
});

describe("a seed before this morning's chores", { timeout: 30_000 }, () => {
  // #1379: a seed at dawn (a reset, or the browser demo opened early in a visitor's zone) showed chores done later.
  it("SET-3: leaves out the chores not done yet, and their points", async () => {
    await empty();
    const dawn = TODAY.toZonedDateTime({
      timeZone: DEMO_TIME_ZONE,
      plainTime: "05:00",
    }).toInstant();
    await seedDemo(db, { auth, today: TODAY, now: dawn, logger: capture().logger });
    const completions = await db.choreCompletion.findMany();
    expect(
      completions.filter((row) => Temporal.Instant.compare(toInstant(row.completedAt), dawn) > 0),
    ).toEqual([]);
    expect(await db.pointEntry.count({ where: { reason: "chore" } })).toBe(0);
    expect(
      await db.pointEntry.count({ where: { createdAt: { gt: new Date(dawn.epochMilliseconds) } } }),
    ).toBe(0);
  });
});
