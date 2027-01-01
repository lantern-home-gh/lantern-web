// seed.ts: loads the demo household into an empty database: the plan's rows with their fixed ids, and one demo admin
// whose password and PIN come from a cryptographic source, differ on every seed, and are logged once.

// Non-production workers call seedDemoIfEmpty at startup (docs/decisions/65-demo-seed.md).

import { randomBytes, randomInt } from "node:crypto";
import {
  Temporal,
  currencyForLocale,
  mediaKey,
  normalizeSourceUrl,
  nowInstant,
  parseIngredientLines,
  productKey,
} from "@app/shared";
import { recordAudit } from "../audit";
import { createAccount } from "../auth/account";
import { getAuth, type Auth } from "../auth/auth";
import { toEventColumns } from "../db/calendar";
import { fromInstant, fromPlainDate } from "../db/dates";
import { writePhotoFiles } from "../files/photos";
import { placeholderPng } from "../images/placeholder";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { getAppEnv } from "../env";
import { ConflictError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import { householdExists } from "../household/household";
import { createLogger, type Logger } from "../logger";
import { daysRule } from "../routines/routines";
import { hashPin } from "../members/pin";
import { demoBudget, type DemoBudget } from "./budget-plan";
import { demoLibrary, type DemoLibrary } from "./photos-plan";
import {
  DEMO_ADMIN_EMAIL,
  DEMO_CONTRIBUTOR_EMAIL,
  DEMO_TIME_ZONE,
  demoPlan,
  type DemoPlan,
} from "./plan";

export interface SeedOptions {
  /** The environment, for the photo directory (APP_DATA_DIR); the process's own by default. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Better Auth, for the demo admin's login; the process's own by default. */
  readonly auth?: Auth;
  /** Today in the demo household's zone; the real one by default. Tests pass a fixed day. */
  readonly today?: Temporal.PlainDate;
  /**
   * The moment of the seed, the real clock's by default: this morning's chores done after it are left out. With a fixed
   * `today` and no `now`, all of them are kept.
   */
  readonly now?: Temporal.Instant;
  /**
   * The household's time zone, {@link DEMO_TIME_ZONE} by default. The browser demo passes the visitor's, so the
   * household's today and its family's wall-clock times are the visitor's own (the app formats in the household's zone).
   */
  readonly timeZone?: string;
  /** Where the demo admin's credentials are printed, once. */
  readonly logger?: Logger;
}

export interface SeedResult {
  readonly householdId: string;
  readonly email: string;
  readonly password: string;
  readonly pin: string;
  /** Grandma Rose's login, the demo's contributor. */
  readonly contributorEmail: string;
  readonly contributorPassword: string;
  readonly events: number;
}

/**
 * Loads the demo household into an empty database.
 *
 * The password and PIN come from `node:crypto`, not the plan's seeded generator: the dev environment is public, so
 * a demo login that was the same everywhere (or written down anywhere) would be a login for anyone. They are logged
 * once, as fields of one line, and never stored except as hashes.
 *
 * @param db - The database.
 * @param options - Better Auth, today and the moment, the household's time zone, the logger, and the environment.
 * @returns What was created, with the demo admin's credentials.
 * @throws ConflictError (`not_empty`) when a household already exists, or when another process seeds first.
 * Side effects: writes the recipes' and the library's placeholder photos under APP_DATA_DIR (best effort), creates
 * Better Auth users and accounts for the admin and the contributor, then the household, members, PIN, calendars,
 * events, keyword rules, countdowns, lists with their items, products, stores with their layouts, chores with this
 * morning's completions so far, a routine, rewards and a savings goal, a habit with its logs, the points all of it
 * earned, meal slots, photos, albums, recipes, this week's meals, a template week, and the budget (switched on, two
 * adults' budgets with last month's and this month's transactions) in one transaction; deletes any
 * setup token; records `household.seed` in the audit log; publishes change notices; logs the credentials.
 */
export async function seedDemo(db: Db, options: SeedOptions = {}): Promise<SeedResult> {
  if (await householdExists(db)) throw notEmpty();
  const zone = options.timeZone ?? DEMO_TIME_ZONE;
  // The clock decides today and how much of its morning has happened, unless a test fixes the day.
  let { today, now } = options;
  if (today === undefined) {
    now ??= nowInstant();
    today = now.toZonedDateTimeISO(zone).toPlainDate();
  }
  const plan = demoPlan(today, zone, now);
  const admin = plan.members.find((member) => member.id === plan.adminId);
  const contributor = plan.members.find((member) => member.role === "contributor");
  if (admin === undefined || contributor === undefined) {
    throw new Error("The demo plan has no admin, or no contributor.");
  }
  const library = demoLibrary(today);
  const sam = plan.members.find((member) => member.role === "adult");
  const budget = sam === undefined ? undefined : demoBudget(today, plan.adminId, sam.id);

  const password = randomBytes(18).toString("base64url");
  const pin = String(randomInt(0, 10_000)).padStart(4, "0");
  const pinHash = await hashPin(pin);
  const user = await createAccount(
    { email: DEMO_ADMIN_EMAIL, name: admin.name, password },
    options.auth ?? getAuth(),
  );
  // Grandma Rose's own login, so the contributor's app (APP-5) can be tried on the demo.
  const contributorPassword = randomBytes(18).toString("base64url");
  const contributorUser = await createAccount(
    { email: DEMO_CONTRIBUTOR_EMAIL, name: contributor.name, password: contributorPassword },
    options.auth ?? getAuth(),
  ).catch(async (error: unknown) => {
    await db.user.delete({ where: { id: user.id } }).catch(() => undefined);
    throw error;
  });
  const logger = options.logger ?? createLogger("seed");
  const photoIds = await writeDemoPhotos(plan, library, options.env ?? process.env, logger);
  try {
    await db.$transaction((tx) =>
      writeDemo(tx, plan, user.id, pinHash, photoIds, {
        library,
        contributorUserId: contributorUser.id,
        budget,
      }),
    );
  } catch (error) {
    // Better Auth cascades the account and any session with the user, as setup does.
    await db.user.delete({ where: { id: user.id } }).catch(() => undefined);
    await db.user.delete({ where: { id: contributorUser.id } }).catch(() => undefined);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw notEmpty();
    }
    throw error;
  }

  logger.info(
    {
      email: DEMO_ADMIN_EMAIL,
      password,
      pin,
      contributorEmail: DEMO_CONTRIBUTOR_EMAIL,
      contributorPassword,
    },
    "Demo household loaded. Sign in with this email and password, and unlock displays with this PIN; Grandma Rose, the contributor, signs in with hers. They are shown only here.",
  );
  return {
    householdId: plan.household.id,
    email: DEMO_ADMIN_EMAIL,
    password,
    pin,
    contributorEmail: DEMO_CONTRIBUTOR_EMAIL,
    contributorPassword,
    events: plan.events.length,
  };
}

/**
 * Seeds the demo household when this isn't production and the database has no household (OPS-6); does nothing
 * otherwise. Called by the worker at startup.
 *
 * @param db - The database.
 * @param options - The environment (`APP_ENV`), and what {@link seedDemo} takes.
 * @param options.env - The process environment.
 * @returns What was created, or `null` when nothing was.
 * @throws What {@link seedDemo} throws, except the conflict of another process seeding first.
 */
export async function seedDemoIfEmpty(
  db: Db,
  options: SeedOptions & { readonly env: { readonly APP_ENV?: string | undefined } },
): Promise<SeedResult | null> {
  if (getAppEnv(options.env.APP_ENV) === "prod") return null;
  if (await householdExists(db)) return null;
  try {
    return await seedDemo(db, options);
  } catch (error) {
    // Two workers starting together both find the database empty; the household's singleton lets one win.
    if (error instanceof ConflictError) return null;
    throw error;
  }
}

/**
 * Writes the plan's rows. Every insert skips rows whose id (or unique key) exists already, so running it twice
 * leaves one copy of each row: the seed is idempotent per id.
 *
 * @param tx - The transaction.
 * @param plan - The demo household.
 * @param userId - The demo admin's login.
 * @param pinHash - The demo admin's hashed PIN.
 * @param photoIds - The photos whose files were written, with their size; the others' recipes are seeded without a
 *   photo.
 * Side effects: the rows, the audit entry, and change notices; deletes any setup token, since setup is done.
 */
export async function writeDemo(
  tx: Tx,
  plan: DemoPlan,
  userId: string,
  pinHash: string,
  photoIds: ReadonlyMap<string, number> = new Map(),
  extra: {
    readonly library?: DemoLibrary;
    readonly contributorUserId?: string;
    readonly budget?: DemoBudget;
  } = {},
): Promise<void> {
  const { household } = plan;
  await tx.household.createMany({
    data: [
      {
        id: household.id,
        name: household.name,
        timezone: household.timezone,
        locale: household.locale,
        timeFormat: household.timeFormat,
        weekStart: household.weekStart,
        units: household.units,
        locationLabel: household.location.label,
        lat: household.location.lat,
        lon: household.location.lon,
        // The demo shows the budget (BUD-6), in the currency its locale's region uses, as turning it on fixes it.
        ...(extra.budget === undefined
          ? {}
          : { settings: { budget: true, budgetCurrency: currencyForLocale(household.locale) } }),
      },
    ],
    skipDuplicates: true,
  });
  await tx.member.createMany({
    data: plan.members.map((member) => ({
      id: member.id,
      name: member.name,
      color: member.color,
      avatarEmoji: member.avatarEmoji,
      buddyId: member.buddyId ?? null,
      role: member.role,
      birthday: member.birthday === null ? null : fromPlainDate(member.birthday),
      sortOrder: member.sortOrder,
      userId:
        member.id === plan.adminId
          ? userId
          : member.role === "contributor"
            ? (extra.contributorUserId ?? null)
            : null,
    })),
    skipDuplicates: true,
  });
  await tx.memberPin.createMany({
    data: [{ memberId: plan.adminId, pinHash }],
    skipDuplicates: true,
  });
  await tx.calendar.createMany({
    data: plan.calendars.map((calendar) => ({
      id: calendar.id,
      kind: calendar.kind,
      name: calendar.name,
      color: calendar.color,
      sortOrder: calendar.sortOrder,
      visible: calendar.visible ?? true,
    })),
    skipDuplicates: true,
  });
  await tx.calendarDefaultMember.createMany({
    data: plan.calendars.flatMap((calendar) =>
      calendar.defaultMemberIds.map((memberId) => ({ calendarId: calendar.id, memberId })),
    ),
    skipDuplicates: true,
  });
  await tx.event.createMany({
    data: plan.events.map((event) => ({
      id: event.id,
      calendarId: event.calendarId,
      uid: `${event.id}@lantern`,
      title: event.title,
      location: event.location,
      ...toEventColumns({ when: event.when, rrule: event.rrule, exdates: [] }),
      membersManual: event.memberIds !== null,
    })),
    skipDuplicates: true,
  });
  await tx.eventMember.createMany({
    data: plan.events.flatMap((event) =>
      (event.memberIds ?? []).map((memberId) => ({ eventId: event.id, memberId })),
    ),
    skipDuplicates: true,
  });
  await tx.memberRule.createMany({
    data: plan.rules.map((rule, priority) => ({
      id: rule.id,
      pattern: rule.pattern,
      matchType: "contains" as const,
      priority,
    })),
    skipDuplicates: true,
  });
  await tx.memberRuleMember.createMany({
    data: plan.rules.flatMap((rule) =>
      rule.memberIds.map((memberId) => ({ ruleId: rule.id, memberId })),
    ),
    skipDuplicates: true,
  });
  await tx.countdown.createMany({
    data: plan.countdowns.map((countdown) => ({
      id: countdown.id,
      title: countdown.title,
      emoji: countdown.emoji,
      eventId: countdown.eventId,
      birthdayMemberId: countdown.birthdayMemberId,
    })),
    skipDuplicates: true,
  });
  await tx.countdownMember.createMany({
    data: plan.countdowns.flatMap((countdown) =>
      countdown.memberIds.map((memberId) => ({ countdownId: countdown.id, memberId })),
    ),
    skipDuplicates: true,
  });
  // Products before the items that name them (LST-10).
  await tx.product.createMany({
    data: plan.products.map((product) => ({
      id: product.id,
      name: product.name,
      category: product.category,
      lastBoughtAt: product.lastBoughtAt === null ? null : fromInstant(product.lastBoughtAt),
    })),
    skipDuplicates: true,
  });
  await tx.productKey.createMany({
    data: plan.products.map((product) => ({ key: product.key, productId: product.id })),
    skipDuplicates: true,
  });
  await tx.list.createMany({
    data: plan.lists.map((list) => ({
      id: list.id,
      name: list.name,
      color: list.color,
      icon: list.icon,
      type: list.type,
      isDefaultGrocery: list.isDefaultGrocery ? true : null,
      sortOrder: list.sortOrder,
    })),
    skipDuplicates: true,
  });
  await tx.listItem.createMany({
    data: plan.lists.flatMap((list) =>
      list.items.map((item) => ({
        id: item.id,
        listId: list.id,
        text: item.text,
        quantity: item.quantity,
        unit: item.unit,
        category: item.category,
        checked: item.checkedAt !== null,
        checkedAt: item.checkedAt === null ? null : fromInstant(item.checkedAt),
        sortOrder: item.sortOrder,
        dueDate: item.dueDate === undefined ? null : fromPlainDate(item.dueDate),
        dueTime: item.dueTime ?? null,
        note: item.note ?? null,
        productId: item.productId ?? null,
      })),
    ),
    skipDuplicates: true,
  });
  await tx.listItemAssignee.createMany({
    data: plan.lists.flatMap((list) =>
      list.items.flatMap((item) =>
        item.assigneeIds.map((memberId) => ({ listItemId: item.id, memberId })),
      ),
    ),
    skipDuplicates: true,
  });
  await tx.listItemComment.createMany({
    data: plan.lists.flatMap((list) =>
      list.items.flatMap((item) =>
        (item.comments ?? []).map((comment) => ({
          id: comment.id,
          listItemId: item.id,
          memberId: comment.memberId,
          text: comment.text,
          createdAt: fromInstant(comment.createdAt),
        })),
      ),
    ),
    skipDuplicates: true,
  });
  await tx.listCommentLink.createMany({
    data: plan.lists
      .flatMap((list) => list.items)
      .flatMap((item) => item.comments ?? [])
      .flatMap((comment) =>
        comment.link === undefined
          ? []
          : [{ commentId: comment.id, position: 0, status: "ready" as const, ...comment.link }],
      ),
    skipDuplicates: true,
  });
  await tx.store.createMany({
    data: plan.stores.map((store) => ({
      id: store.id,
      name: store.name,
      sortOrder: store.sortOrder,
    })),
    skipDuplicates: true,
  });
  await tx.storeCategory.createMany({
    data: plan.stores.flatMap((store) =>
      store.layout.map((entry, sortOrder) => ({ storeId: store.id, ...entry, sortOrder })),
    ),
    skipDuplicates: true,
  });
  await tx.chore.createMany({
    data: plan.chores.map((chore) => ({
      id: chore.id,
      title: chore.title,
      emoji: chore.emoji,
      scheduleRrule: chore.rrule,
      startsOn: fromPlainDate(chore.startsOn),
      dueTimes: [...chore.dueTimes],
      points: chore.points,
      showOnDisplay: chore.showOnDisplay,
      rotation: chore.rotation,
      rotationStartedOn: fromPlainDate(chore.startsOn),
      missedPolicy: chore.missedPolicy,
    })),
    skipDuplicates: true,
  });
  await tx.choreAssignee.createMany({
    data: plan.chores.flatMap((chore) =>
      chore.assigneeIds.map((memberId, position) => ({ choreId: chore.id, memberId, position })),
    ),
    skipDuplicates: true,
  });
  await tx.routine.createMany({
    data: plan.routines.map((routine) => ({
      id: routine.id,
      memberId: routine.memberId,
      name: routine.name,
      windowStart: routine.windowStart,
      windowEnd: routine.windowEnd,
      daysRrule: daysRule(routine.days),
      pointsOnComplete: routine.points,
    })),
    skipDuplicates: true,
  });
  await tx.routineStep.createMany({
    data: plan.routines.flatMap((routine) =>
      routine.steps.map((step, sortOrder) => ({ ...step, routineId: routine.id, sortOrder })),
    ),
    skipDuplicates: true,
  });
  await tx.reward.createMany({
    data: plan.rewards.map((reward) => ({
      id: reward.id,
      title: reward.title,
      emoji: reward.emoji,
      cost: reward.cost,
      quantityRemaining: reward.quantityRemaining,
    })),
    skipDuplicates: true,
  });
  await tx.rewardMember.createMany({
    data: plan.rewards.flatMap((reward) =>
      reward.memberIds.map((memberId) => ({ rewardId: reward.id, memberId })),
    ),
    skipDuplicates: true,
  });
  await tx.savingsGoal.createMany({ data: [...plan.savingsGoals], skipDuplicates: true });
  await tx.habit.createMany({
    data: plan.habits.map((habit) => ({
      id: habit.id,
      memberId: habit.memberId,
      title: habit.title,
      emoji: habit.emoji,
      targetCount: habit.target,
      period: habit.period,
      pointsPerLog: habit.points,
    })),
    skipDuplicates: true,
  });
  await tx.habitLog.createMany({
    data: plan.habits.flatMap((habit) =>
      habit.logged.map((date) => ({ habitId: habit.id, date: fromPlainDate(date), count: 1 })),
    ),
    skipDuplicates: true,
  });
  await tx.choreCompletion.createMany({
    data: plan.choreCompletions.map((completion) => ({
      id: completion.id,
      choreId: completion.choreId,
      occurrenceDate: fromPlainDate(completion.date),
      occurrenceTime: completion.time,
      memberId: completion.memberId,
      status: "done" as const,
      completedAt: fromInstant(completion.completedAt),
    })),
    skipDuplicates: true,
  });
  // The ledger refuses updates and deletes, not inserts, so a repeated seed skips what it has. Each entry keeps the
  // plan's time rather than the seed's, since the recap and History count points by when they were written.
  await tx.pointEntry.createMany({
    data: plan.pointEntries.map((entry) => ({
      id: entry.id,
      memberId: entry.memberId,
      delta: entry.delta,
      reason: entry.reason,
      note: entry.note ?? null,
      refType: entry.refType ?? null,
      refId: entry.refId ?? null,
      createdBy: "system",
      createdAt: fromInstant(entry.createdAt),
    })),
    skipDuplicates: true,
  });
  await tx.mealSlot.createMany({
    data: plan.mealSlots.map((slot) => ({ ...slot })),
    skipDuplicates: true,
  });
  await tx.photo.createMany({
    data: plan.recipes
      .filter((recipe) => photoIds.has(recipe.photoId))
      .map((recipe) => ({
        id: recipe.photoId,
        displayKey: mediaKey(recipe.photoId, "display", "png"),
        thumbKey: mediaKey(recipe.photoId, "thumb", "png"),
        width: DEMO_PHOTO.display.width,
        height: DEMO_PHOTO.display.height,
        bytes: photoIds.get(recipe.photoId),
        source: "recipe" as const,
        storage: "local" as const,
      })),
    skipDuplicates: true,
  });
  await writeDemoLibrary(tx, extra.library, photoIds, plan.household.timezone);
  const productIds = new Map(plan.products.map((product) => [product.key, product.id]));
  await tx.recipe.createMany({
    data: plan.recipes.map((recipe) => ({
      id: recipe.id,
      photoId: photoIds.has(recipe.photoId) ? recipe.photoId : null,
      title: recipe.title,
      sourceUrl: recipe.sourceUrl === null ? null : normalizeSourceUrl(recipe.sourceUrl),
      servings: recipe.servings,
      yieldText: recipe.yieldText,
      prepMinutes: recipe.prepMinutes,
      cookMinutes: recipe.cookMinutes,
      totalMinutes: recipe.totalMinutes,
      // Parsed as the API parses them, so the demo's quantities scale and merge like anyone's, each line naming the
      // product its key finds (LST-10), as saving the recipe would.
      ingredients: parseIngredientLines(recipe.ingredientLines).map((line) => ({
        ...line,
        productId: productIds.get(productKey(line.text)) ?? null,
      })),
      steps: recipe.steps.map((step) => ({ ...step })),
      tags: [...recipe.tags],
      favorite: recipe.favorite,
      createdByMemberId: plan.adminId,
    })),
    skipDuplicates: true,
  });
  // Each member's own stars (MEAL-3, #1804), so a recipe shows the household's average.
  await tx.recipeRating.createMany({
    data: plan.recipes.flatMap((recipe) =>
      recipe.ratings.map((rating) => ({ recipeId: recipe.id, ...rating })),
    ),
    skipDuplicates: true,
  });
  await tx.recipeCook.createMany({
    data: plan.recipeCooks.map((cook) => ({
      id: cook.id,
      recipeId: cook.recipeId,
      madeOn: fromPlainDate(cook.date),
      note: cook.note,
      memberId: cook.memberId,
    })),
    skipDuplicates: true,
  });
  await tx.mealEntry.createMany({
    data: plan.mealEntries.map((entry) => ({
      id: entry.id,
      date: fromPlainDate(entry.date),
      slotId: entry.slotId,
      recipeId: entry.recipeId,
      freeText: entry.freeText,
    })),
    skipDuplicates: true,
  });
  await tx.mealEntryMember.createMany({
    data: plan.mealEntries.flatMap((entry) =>
      entry.memberIds.map((memberId) => ({ mealEntryId: entry.id, memberId })),
    ),
    skipDuplicates: true,
  });
  await tx.listItemRecipe.createMany({
    data: plan.listItemRecipes.map((link) => ({ ...link })),
    skipDuplicates: true,
  });
  await tx.mealTemplate.createMany({
    data: [
      {
        id: plan.mealTemplate.id,
        name: plan.mealTemplate.name,
        entries: plan.mealTemplate.entries.map((entry) => ({
          ...entry,
          memberIds: [...entry.memberIds],
        })),
      },
    ],
    skipDuplicates: true,
  });
  if (extra.budget !== undefined) await writeDemoBudget(tx, extra.budget);
  await tx.setupToken.deleteMany();
  await recordAudit(tx, {
    principal: { kind: "user", userId, memberId: plan.adminId, role: "admin" },
    action: "household.seed",
    entity: "household",
    entityId: household.id,
    diff: { members: plan.members.length, events: plan.events.length },
  });
  await publishChange(tx, [
    "household",
    "member",
    "calendar",
    "event",
    "member_rule",
    "countdown",
    "list",
    "list_item",
    "product",
    "store",
    "meal_slot",
    "recipe",
    "meal_entry",
    "meal_template",
    "chore",
    "points",
    "routine",
    "budget",
    "budget_entry",
    "photo",
    "album",
  ]);
}

/**
 * Writes the demo's budget: the starter categories, two adults' budgets and plans, the merchants, transactions with
 * their shares, a repayment, and a repeat with its copies, each skipped when its id is there already.
 *
 * @param tx - The transaction.
 * @param budget - The rows, from demoBudget.
 * Side effects: writes the budget's tables.
 */
async function writeDemoBudget(tx: Tx, budget: DemoBudget): Promise<void> {
  await tx.budgetCategory.createMany({ data: [...budget.categories], skipDuplicates: true });
  await tx.budget.createMany({ data: [...budget.budgets], skipDuplicates: true });
  await tx.budgetViewer.createMany({ data: [...budget.viewers], skipDuplicates: true });
  await tx.budgetPlan.createMany({ data: [...budget.plans], skipDuplicates: true });
  await tx.budgetRepeat.createMany({
    data: budget.repeats.map((repeat) => ({
      id: repeat.id,
      memberId: repeat.memberId,
      dayOfMonth: repeat.dayOfMonth,
      entry: { ...repeat.entry, note: null },
      nextMonth: fromPlainDate(repeat.nextMonth.toPlainDate({ day: 1 })),
    })),
    skipDuplicates: true,
  });
  await tx.budgetMerchant.createMany({
    data: budget.merchants.map((merchant) => ({
      id: merchant.id,
      name: merchant.name,
      nameKey: merchant.name.toLowerCase(),
    })),
    skipDuplicates: true,
  });
  await tx.budgetMerchantAlias.createMany({
    data: budget.merchants.flatMap((merchant) =>
      merchant.aliases.map((alias) => ({ ...alias, merchantId: merchant.id })),
    ),
    skipDuplicates: true,
  });
  await tx.budgetMerchantPart.createMany({
    data: budget.merchants.flatMap((merchant) =>
      merchant.parts.map((part) => ({ ...part, merchantId: merchant.id })),
    ),
    skipDuplicates: true,
  });
  await tx.budgetMerchantPreference.createMany({
    data: budget.merchants.flatMap((merchant) =>
      merchant.preferences.map((preference) => ({
        merchantId: merchant.id,
        memberId: preference.memberId,
        split: preference.split,
      })),
    ),
    skipDuplicates: true,
  });
  await tx.budgetEntry.createMany({
    data: budget.entries.map((entry) => ({
      id: entry.id,
      date: fromPlainDate(entry.date),
      amount: entry.amount,
      payee: entry.payee,
      merchantId: entry.merchantId,
      paidByMemberId: entry.paidByMemberId,
      source: entry.repeatId === null ? ("typed" as const) : ("repeat" as const),
      repeatId: entry.repeatId,
    })),
    skipDuplicates: true,
  });
  await tx.budgetEntryPart.createMany({
    data: budget.entries.flatMap((entry) =>
      entry.parts.map((part, position) => ({ ...part, entryId: entry.id, position })),
    ),
    skipDuplicates: true,
  });
  await tx.budgetShare.createMany({
    data: budget.entries.flatMap((entry) =>
      entry.shares.map((share) => ({
        ...share,
        entryId: entry.id,
        addedByMemberId: entry.paidByMemberId,
      })),
    ),
    skipDuplicates: true,
  });
  await tx.budgetSettlement.createMany({
    data: budget.settlements.map((settlement) => ({
      ...settlement,
      date: fromPlainDate(settlement.date),
      month: fromPlainDate(settlement.month.toPlainDate({ day: 1 })),
    })),
    skipDuplicates: true,
  });
}

/**
 * Writes the demo's library: its photos whose files were written, taken at 10:00 and added at 18:00 on the household's
 * clock, each standing in the library by when it was taken; and its albums with those photos.
 *
 * @param tx - The seed's transaction.
 * @param library - The photos and albums; none for a plan without a library.
 * @param photoIds - The photos whose files were written, with their size; the others are left out.
 * @param timeZone - The household's zone.
 *
 * Side effects: inserts `photo`, `album`, and `album_photo` rows.
 */
async function writeDemoLibrary(
  tx: Tx,
  library: DemoLibrary | undefined,
  photoIds: ReadonlyMap<string, number>,
  timeZone: string,
): Promise<void> {
  if (library === undefined) return;
  const at = (date: Temporal.PlainDate, time: string) =>
    fromInstant(
      date.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from(time) }).toInstant(),
    );
  await tx.photo.createMany({
    data: library.photos
      .filter((photo) => photoIds.has(photo.id))
      .map((photo) => ({
        id: photo.id,
        displayKey: mediaKey(photo.id, "display", "png"),
        thumbKey: mediaKey(photo.id, "thumb", "png"),
        ...(photo.portrait ? DEMO_LIBRARY.portrait : DEMO_LIBRARY.landscape),
        takenAt: at(photo.takenOn, "10:00"),
        sortedAt: at(photo.takenOn, "10:00"),
        createdAt: at(photo.addedOn, "18:00"),
        caption: photo.caption,
        bytes: photoIds.get(photo.id),
        // As an earlier Immich sync would have left it (SET-3): photos-plan.ts says why.
        source: "immich" as const,
        sourceRef: photo.assetId,
        // No Immich has these: the files written above are all there is of them.
        storage: "local" as const,
        status: "ready" as const,
      })),
    skipDuplicates: true,
  });
  await tx.album.createMany({
    data: library.albums.map((album) => ({
      id: album.id,
      name: album.name,
      immichAlbumId: album.immichAlbumId,
    })),
    skipDuplicates: true,
  });
  await tx.albumPhoto.createMany({
    data: library.albums.flatMap((album) =>
      album.photoIds
        .filter((photoId) => photoIds.has(photoId))
        .map((photoId) => ({ albumId: album.id, photoId })),
    ),
    skipDuplicates: true,
  });
}

/**
 * The error for a database that isn't empty.
 *
 * @returns The conflict.
 */
function notEmpty(): ConflictError {
  return new ConflictError(
    "The database already has a household; the demo seed loads only into an empty one.",
    "not_empty",
  );
}

/** The demo's placeholder photo sizes: a display rendition and a thumbnail, as the image pipeline makes them. */
const DEMO_PHOTO = {
  display: { width: 1600, height: 1200 },
  thumb: { width: 480, height: 360 },
} as const;

/**
 * The library's placeholders, smaller than the recipes' photos: twelve gradients drawn at 1600×1200 made each seed, and
 * Reset to demo, slow enough to time out its tests on CI (#637), and a gradient scales up without looking worse.
 */
const DEMO_LIBRARY = {
  landscape: { width: 1200, height: 900 },
  portrait: { width: 900, height: 1200 },
} as const;

/**
 * Draws and writes each demo photo's placeholder, the recipes' and the library's, before the seed's transaction (files
 * can't roll back, and a reseed with the same fixed ids overwrites them). Best effort: a photo that can't be written is
 * left out, with a warning, and its recipe or its place in the library is seeded without it, so a read-only data
 * directory never stops the demo loading.
 *
 * @param plan - The demo household.
 * @param library - The demo's photo library.
 * @param env - The environment, for APP_DATA_DIR.
 * @param logger - Where a failure is reported.
 * @returns The photos whose files were written, by id, with both files' bytes together, for storage usage.
 *
 * Side effects: writes `photos/<id>/` for each photo under APP_DATA_DIR.
 */
async function writeDemoPhotos(
  plan: DemoPlan,
  library: DemoLibrary,
  env: Readonly<Record<string, string | undefined>>,
  logger: Logger,
): Promise<Map<string, number>> {
  const pictures = [
    ...plan.recipes.map((recipe) => ({
      id: recipe.photoId,
      seed: recipe.title,
      display: DEMO_PHOTO.display,
    })),
    ...library.photos.map((photo) => ({
      id: photo.id,
      seed: photo.caption,
      display: photo.portrait ? DEMO_LIBRARY.portrait : DEMO_LIBRARY.landscape,
    })),
  ];
  const written = new Map<string, number>();
  for (const picture of pictures) {
    const { display } = picture;
    try {
      const files = [
        {
          key: mediaKey(picture.id, "display", "png"),
          bytes: placeholderPng(picture.seed, display.width, display.height),
        },
        {
          key: mediaKey(picture.id, "thumb", "png"),
          bytes: placeholderPng(picture.seed, DEMO_PHOTO.thumb.width, DEMO_PHOTO.thumb.height),
        },
      ];
      await writePhotoFiles(picture.id, files, env);
      written.set(
        picture.id,
        files.reduce((sum, file) => sum + file.bytes.length, 0),
      );
    } catch (error) {
      logger.warn(
        { err: error, photoId: picture.id },
        "Couldn't write a demo photo; seeding without it.",
      );
    }
  }
  return written;
}
