// export.int.test.ts: "Export everything" against a real database holding the demo household, a paired display, a
// subscribed calendar, and a recipe photo.

// Every model is either exported or excluded with a reason, every exported table has its rows, the zip holds data.json
// and the photo's files (and skips a photo whose files are gone), and no password, PIN, token, or link secret is in it.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { Temporal, mediaKey } from "@app/shared";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setPin } from "../admin/admin";
import { createAuth } from "../auth/auth";
import { getDb } from "../db";
import { ForbiddenError } from "../errors";
import { writePhotoFiles } from "../files/photos";
import { brokenDataDir } from "../files/test-support";
import { Prisma } from "../generated/prisma/client";
import { createLogger } from "../logger";
import type { Principal } from "../principal";
import { seedDemo } from "../seed/seed";
import { EXCLUDED_TABLES, exportEverything } from "./export";

const db = getDb();
let admin: Principal;
const secrets: string[] = [];

/** The admin's PIN: six digits, as no amount in the demo's budget is. */
const PIN = "739104";

/** Each exported model and its key in data.json. */
const EXPORTED: Readonly<Record<string, string>> = {
  Household: "household",
  Member: "members",
  MemberDashboard: "memberDashboards",
  Calendar: "calendars",
  CalendarDefaultMember: "calendarDefaultMembers",
  CalendarFeed: "calendarFeeds",
  Event: "events",
  EventMember: "eventMembers",
  MemberRule: "memberRules",
  MemberRuleMember: "memberRuleMembers",
  Countdown: "countdowns",
  CountdownMember: "countdownMembers",
  OutboundFeed: "outboundFeeds",
  OutboundFeedMember: "outboundFeedMembers",
  UploadLink: "uploadLinks",
  PhotoUpload: "photoUploads",
  List: "lists",
  ListItem: "listItems",
  ListItemAssignee: "listItemAssignees",
  ListItemComment: "listItemComments",
  ListCommentLink: "listCommentLinks",
  AisleKeyword: "aisleKeywords",
  Product: "products",
  ProductKey: "productKeys",
  ProductPair: "productPairs",
  ProductSplit: "productSplits",
  Store: "stores",
  StoreCategory: "storeCategories",
  Chore: "chores",
  ChoreAssignee: "choreAssignees",
  ChoreCompletion: "choreCompletions",
  PointEntry: "pointEntries",
  Routine: "routines",
  RoutineStep: "routineSteps",
  RoutineRun: "routineRuns",
  Reward: "rewards",
  RewardMember: "rewardMembers",
  Redemption: "redemptions",
  SavingsGoal: "savingsGoals",
  Habit: "habits",
  HabitLog: "habitLogs",
  MealSlot: "mealSlots",
  Recipe: "recipes",
  RecipeCook: "recipeCooks",
  RecipeRating: "recipeRatings",
  MealEntry: "mealEntries",
  MealEntryMember: "mealEntryMembers",
  MealTemplate: "mealTemplates",
  ListItemRecipe: "listItemRecipes",
  Photo: "photos",
  Album: "albums",
  AlbumPhoto: "albumPhotos",
  ImmichServer: "immichServers",
  InboxMailbox: "inboxMailboxes",
  InboxMessage: "inboxMessages",
  AiProvider: "aiProviders",
  AiImport: "aiImports",
  ListSync: "listSyncs",
  ListSyncItem: "listSyncItems",
  Link: "links",
  LinkShare: "linkShares",
  LinkAlbumShare: "linkAlbumShares",
  LinkedPhoto: "linkedPhotos",
  Budget: "budgets",
  BudgetViewer: "budgetViewers",
  BudgetCategory: "budgetCategories",
  BudgetPlan: "budgetPlans",
  BudgetEntry: "budgetEntries",
  BudgetEntryPart: "budgetEntryParts",
  BudgetShare: "budgetShares",
  BudgetTie: "budgetTies",
  BudgetSettlement: "budgetSettlements",
  BudgetRepeat: "budgetRepeats",
  BudgetAccount: "budgetAccounts",
  BudgetImport: "budgetImports",
  BudgetMerchant: "budgetMerchants",
  BudgetMerchantAlias: "budgetMerchantAliases",
  BudgetMerchantPart: "budgetMerchantParts",
  BudgetMerchantPreference: "budgetMerchantPreferences",
  BudgetMerchantPair: "budgetMerchantPairs",
  Device: "devices",
  DeviceElevation: "deviceElevations",
  User: "users",
  AuditLog: "auditLog",
};

const PHOTO = "0190f3a0-0000-7000-8000-0000000000aa";
const GONE = "0190f3a0-0000-7000-8000-0000000000bb";
const CLIP = "0190f3a0-0000-7000-8000-0000000000cc";
const ELSEWHERE = "0190f3a0-0000-7000-8000-0000000000dd";

beforeAll(async () => {
  // A recipe photo with its files, and one whose files are gone (a restore without the data directory).
  for (const id of [PHOTO, GONE]) {
    await db.photo.create({
      data: {
        id,
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
        width: 1200,
        height: 800,
        source: "recipe",
      },
    });
  }
  // An album holding one of them, so its table and its links have rows.
  await db.album.create({ data: { name: "Holidays", photos: { create: { photoId: PHOTO } } } });
  await writePhotoFiles(PHOTO, [
    { key: mediaKey(PHOTO, "display", "webp"), bytes: Uint8Array.from([1, 2, 3]) },
    { key: mediaKey(PHOTO, "thumb", "webp"), bytes: Uint8Array.from([4]) },
  ]);
  // A short video from Immich: its clip beside its poster's two stills (PHO-7).
  await db.photo.create({
    data: {
      id: CLIP,
      displayKey: mediaKey(CLIP, "display", "webp"),
      thumbKey: mediaKey(CLIP, "thumb", "webp"),
      source: "immich",
      sourceRef: "immich-clip",
      kind: "video",
      durationMs: 12_000,
    },
  });
  await writePhotoFiles(CLIP, [
    { key: mediaKey(CLIP, "display", "webp"), bytes: Uint8Array.from([5]) },
    { key: mediaKey(CLIP, "thumb", "webp"), bytes: Uint8Array.from([6]) },
    { key: mediaKey(CLIP, "clip", "mp4"), bytes: Uint8Array.from([7, 8]) },
  ]);
  // One Immich keeps, with the file it had here not yet removed.
  await db.photo.create({
    data: {
      id: ELSEWHERE,
      displayKey: mediaKey(ELSEWHERE, "display", "webp"),
      thumbKey: mediaKey(ELSEWHERE, "thumb", "webp"),
      source: "immich",
      sourceRef: "immich-photo",
      storage: "immich",
    },
  });
  await writePhotoFiles(ELSEWHERE, [
    { key: mediaKey(ELSEWHERE, "display", "webp"), bytes: Uint8Array.from([9]) },
  ]);
  const auth = createAuth(db, {
    APP_BASE_URL: "http://localhost:3000",
    APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
  });
  const seeded = await seedDemo(db, {
    auth,
    today: Temporal.PlainDate.from("2031-03-12"),
    logger: createLogger("export-test"),
  });
  // NOTE: the seed's PIN is four random digits, which can be one of the demo budget's amounts, written as whole strings
  // ("2750" is 27.50), so the admin gets a fixed one no amount is (#1649).
  await setPin(db, "Alex", PIN);
  const alex = await db.member.findFirstOrThrow({
    where: { role: "admin" },
    include: { pin: true },
  });
  admin = { kind: "user", userId: alex.userId ?? "", memberId: alex.id, role: "admin" };
  const device = await db.device.create({
    data: {
      name: "Kitchen",
      pairedAt: new Date(),
      pairedByMemberId: alex.id,
      tokenHash: "d".repeat(64),
    },
  });
  await db.deviceElevation.create({
    data: { deviceId: device.id, memberId: alex.id, expiresAt: new Date(Date.now() + 60_000) },
  });
  // A chore of Alex's twice a day (CHR-1); the demo seeds none yet.
  await db.chore.create({
    data: {
      title: "Feed the cats",
      scheduleRrule: "FREQ=DAILY",
      startsOn: new Date("2031-03-01"),
      dueTimes: ["07:30", "18:00"],
      rotationStartedOn: new Date("2031-03-01"),
      assignees: { create: [{ memberId: alex.id, position: 0 }] },
      completions: {
        create: [
          {
            occurrenceDate: new Date("2031-03-01"),
            occurrenceTime: "07:30",
            memberId: alex.id,
            status: "done",
            completedAt: new Date("2031-03-01T07:42:00Z"),
          },
        ],
      },
    },
  });
  // A morning routine of Alex's (CHR-5) and a run of it, its first step done; the demo seeds none yet.
  const routine = await db.routine.create({
    data: {
      memberId: alex.id,
      name: "Morning",
      windowStart: "06:30",
      windowEnd: "08:30",
      daysRrule: "FREQ=DAILY",
      steps: { create: [{ title: "Get dressed", emoji: "👕", sortOrder: 0 }] },
    },
    include: { steps: true },
  });
  await db.routineRun.create({
    data: {
      routineId: routine.id,
      date: new Date("2031-03-03"),
      completedStepIds: [routine.steps[0]?.id ?? ""],
    },
  });
  // A bonus for Alex (RWD-2).
  await db.pointEntry.create({
    data: { memberId: alex.id, delta: 5, reason: "bonus", note: "Helped", createdBy: "system" },
  });
  // A request for one of the demo's rewards (RWD-4); the demo seeds none.
  const reward = await db.reward.findFirstOrThrow();
  await db.redemption.create({
    data: { rewardId: reward.id, memberId: alex.id, cost: reward.cost, requestedBy: "system" },
  });
  // And the reward Alex is saving for (RWD-5).
  await db.savingsGoal.create({ data: { memberId: alex.id, rewardId: reward.id } });
  // Alex's own arrangement of Home's cards (DASH-2); the demo seeds none.
  await db.memberDashboard.create({
    data: { memberId: alex.id, cards: [{ card: "todos", visible: true }] },
  });
  // A statement account of Alex's and a file imported into it (BUD-7); the demo seeds none.
  const bankAccount = await db.budgetAccount.create({
    data: { memberId: alex.id, name: "Current account", mapping: {} },
  });
  await db.budgetImport.create({
    data: {
      accountId: bankAccount.id,
      memberId: alex.id,
      fileName: "march.csv",
      counts: { added: 0, skipped: 0 },
    },
  });
  // Two of the demo's merchants marked not the same (BUD-9); the demo seeds none.
  const [merchantA, merchantB] = await db.budgetMerchant.findMany({
    orderBy: { id: "asc" },
    take: 2,
  });
  if (merchantA === undefined || merchantB === undefined) {
    throw new Error("The demo seeds merchants.");
  }
  await db.budgetMerchantPair.create({
    data: { merchantAId: merchantA.id, merchantBId: merchantB.id, markedByMemberId: alex.id },
  });
  // An income of Alex's tied to an expense of theirs it pays back (BUD-10); the demo seeds none.
  const [paidBack, payback] = await Promise.all(
    (["expense", "income"] as const).map((kind) =>
      db.budgetEntry.findFirstOrThrow({
        where: {
          paidByMemberId: alex.id,
          amount: { gt: 0 },
          parts: { some: { category: { kind } } },
        },
        orderBy: { id: "asc" },
      }),
    ),
  );
  await db.budgetTie.create({
    data: { incomeId: payback?.id ?? "", expenseId: paidBack?.id ?? "" },
  });
  // A pair of the demo's products the AI found close (AI-7); the demo seeds none.
  const [first, second] = await db.product.findMany({ orderBy: { id: "asc" }, take: 2 });
  if (first === undefined || second === undefined) throw new Error("The demo seeds products.");
  await db.productPair.create({
    data: {
      productId: first.id,
      otherId: second.id,
      productName: first.name,
      otherName: second.name,
      verdict: "close",
      status: "open",
    },
  });
  // The budget's tables (BUD-1 to BUD-5) come from the demo, which seeds two adults' budgets, one shared, with plans,
  // split transactions, a repayment, and a repeat with its copies.
  // A name an adult kept as one (LST-12); the demo seeds none.
  await db.productSplit.create({
    data: {
      key: "chicken and dumpling",
      parts: ["chicken", "dumplings"],
      joiner: "and",
      status: "kept",
      judge: "rules",
    },
  });
  // An older household's aisle keyword: nothing writes them now (#446), but the table is exported while it's there.
  await db.aisleKeyword.create({ data: { keyword: "ice", category: null } });
  const feed = await db.calendar.create({ data: { kind: "feed", name: "iCloud", color: "sky" } });
  await db.calendarFeed.create({
    data: {
      calendarId: feed.id,
      urlEncrypted: "v1.secret-link-ciphertext",
      resolvedUrlEncrypted: "v1.other-ciphertext",
      host: "p47-caldav.icloud.com",
    },
  });
  await db.immichServer.create({
    data: {
      address: "http://immich.local:2283",
      apiKeyEncrypted: "v1.immich-key-ciphertext",
      serverVersion: "3.3.5",
    },
  });
  await db.inboxMailbox.create({
    data: {
      host: "imap.example.com",
      port: 993,
      security: "tls",
      username: "family@example.com",
      passwordEncrypted: "v1.inbox-password-ciphertext",
      uidValidity: 1n,
      lastUid: 0n,
    },
  });
  await db.aiImport.create({ data: { inputType: "text", input: "Swimming on Tuesdays" } });
  await db.aiProvider.create({
    data: { kind: "anthropic", model: "claude-opus-5-5", apiKeyEncrypted: "v1.ai-key-ciphertext" },
  });
  await db.inboxMessage.create({
    data: {
      messageId: "<invite-1@example.org>",
      fromAddress: "school@example.org",
      subject: "Invitation: Parents' evening",
      receivedAt: new Date("2026-10-22T12:30:00Z"),
      status: "logged",
    },
  });
  await db.outboundFeed.create({
    data: {
      name: "For Grandma",
      family: false,
      tokenHash: "e".repeat(64),
      members: { create: [{ memberId: alex.id }] },
    },
  });
  // An upload link for a relative (PHO-8), its token hash a secret, and a photo waiting from it.
  await db.uploadLink.create({
    data: {
      name: "Grandma",
      tokenHash: "f".repeat(64),
      uploads: { create: { file: "upload.jpg", mimeType: "image/jpeg", bytes: 1200 } },
    },
  });
  // A list mirrored into Home Assistant (LST-6), with one item linked.
  const grocery = await db.list.findFirstOrThrow({ where: { isDefaultGrocery: true } });
  const synced = await db.listSync.create({
    data: {
      listId: grocery.id,
      service: "home_assistant",
      address: "http://homeassistant.local:8123",
      tokenEncrypted: "v1.home-assistant-token-ciphertext",
      remoteListId: "todo.shopping_list",
      remoteListName: "Shopping List",
    },
  });
  const item = await db.listItem.findFirstOrThrow({ where: { listId: grocery.id } });
  await db.listSyncItem.create({ data: { syncId: synced.id, itemId: item.id, remoteId: "uid-1" } });
  // A linked household (LNK-2): its name, address, and public key, none of them secret.
  const linked = await db.link.create({
    data: {
      peerLinkId: "0190f3a0-0000-7000-8000-0000000000dd",
      peerName: "Garcia",
      peerAddress: "https://garcia.example.com",
      peerPublicKey: "A".repeat(43),
    },
  });
  // A local calendar it shares.
  const shared = await db.calendar.findFirstOrThrow({ where: { kind: "local", deletedAt: null } });
  await db.linkShare.create({ data: { linkId: linked.id, calendarId: shared.id } });
  // An album it shares, and one it shares here with a photo listed (LNK-2).
  const holidays = await db.album.findFirstOrThrow({ where: { name: "Holidays" } });
  await db.linkAlbumShare.create({ data: { linkId: linked.id, albumId: holidays.id } });
  await db.album.create({
    data: {
      name: "Garcia's Summer",
      linkId: linked.id,
      linkedRemoteId: "0190f3a0-0000-7000-8000-0000000000ee",
      linkedPhotos: { create: { remoteId: "0190f3a0-0000-7000-8000-0000000000ef" } },
    },
  });
  const account = await db.account.findFirstOrThrow();
  secrets.push(
    seeded.password,
    // NOTE: a PIN's digits turn up by chance in ids and timestamps, so it's looked for as a whole JSON value.
    `"${PIN}"`,
    alex.pin?.pinHash ?? "",
    "d".repeat(64),
    "e".repeat(64),
    "f".repeat(64),
    "v1.secret-link-ciphertext",
    "v1.other-ciphertext",
    "v1.immich-key-ciphertext",
    "v1.inbox-password-ciphertext",
    "v1.ai-key-ciphertext",
    "v1.home-assistant-token-ciphertext",
    account.password ?? "",
  );
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Exports and unzips.
 *
 * @returns The archive's files, and data.json parsed.
 */
async function exported() {
  const { stream, fileName } = await exportEverything(db, admin);
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const files = unzipSync(bytes);
  const text = new TextDecoder().decode(files["data.json"]);
  return { fileName, files, text, data: JSON.parse(text) as Record<string, unknown> };
}

describe("exportEverything", () => {
  it("accounts for every model: exported, or excluded with a reason", () => {
    for (const model of Object.values(Prisma.ModelName)) {
      expect(model in EXPORTED || model in EXCLUDED_TABLES, model).toBe(true);
    }
  });

  it("holds every exported table with its rows, data.json and photos/", async () => {
    const { fileName, files, data } = await exported();
    expect(fileName).toMatch(/^lantern-export-\d{4}-\d{2}-\d{2}\.zip$/);
    // The photo's files, one folder per photo, beside the demo recipes' placeholders; the photo whose files are gone
    // has only its row.
    const names = Object.keys(files);
    expect(names).toEqual(expect.arrayContaining(["data.json", "photos/"]));
    expect(names.filter((name) => name.startsWith(`photos/${PHOTO}/`)).sort()).toEqual([
      `photos/${PHOTO}/${mediaKey(PHOTO, "display", "webp")}`,
      `photos/${PHOTO}/${mediaKey(PHOTO, "thumb", "webp")}`,
    ]);
    expect(names.some((name) => name.startsWith(`photos/${GONE}/`))).toBe(false);
    expect(names.filter((name) => name.startsWith(`photos/${CLIP}/`)).sort()).toEqual([
      `photos/${CLIP}/${mediaKey(CLIP, "clip", "mp4")}`,
      `photos/${CLIP}/${mediaKey(CLIP, "display", "webp")}`,
      `photos/${CLIP}/${mediaKey(CLIP, "thumb", "webp")}`,
    ]);
    // The test's photo's two files and the clip's three, and two for each of the demo's 6 recipe photos and 12 library
    // photos. The photo Immich keeps has only its row, which says so.
    expect(names.filter((name) => name.startsWith("photos/") && name !== "photos/")).toHaveLength(
      2 + 3 + 2 * 6 + 2 * 12,
    );
    expect([...(files[`photos/${PHOTO}/${mediaKey(PHOTO, "display", "webp")}`] ?? [])]).toEqual([
      1, 2, 3,
    ]);
    expect((data.photos as { id: string }[]).map((photo) => photo.id)).toEqual(
      expect.arrayContaining([PHOTO, GONE]),
    );
    expect(data.photos).toContainEqual(
      expect.objectContaining({ id: ELSEWHERE, storage: "immich", sourceRef: "immich-photo" }),
    );
    expect(data).toMatchObject({ format: "lantern-export", version: 1 });
    expect((data.household as { name: string }).name).toBe("The Rivera Family");
    for (const key of Object.values(EXPORTED)) {
      if (key === "household") continue;
      expect(Array.isArray(data[key]), key).toBe(true);
      expect((data[key] as unknown[]).length, key).toBeGreaterThan(0);
    }
    expect(await db.auditLog.count({ where: { action: "household.export" } })).toBeGreaterThan(0);
  });

  // The zip may be all someone keeps, so one that left photos out without a word would lose them.
  it("OPS-1: fails the download when the photos can't be read", async () => {
    vi.stubEnv("APP_DATA_DIR", (await brokenDataDir()).APP_DATA_DIR);
    const { stream } = await exportEverything(db, admin);
    await expect(new Response(stream).arrayBuffer()).rejects.toThrow();
    vi.unstubAllEnvs();
  });

  it("leaves out every secret: passwords, PINs, tokens, and links", async () => {
    const { text } = await exported();
    for (const column of [
      "pinHash",
      "tokenHash",
      "password",
      "urlEncrypted",
      "resolvedUrlEncrypted",
      "tokenEncrypted",
      "passwordEncrypted",
      "apiKeyEncrypted",
    ]) {
      expect(text).not.toContain(`"${column}"`);
    }
    for (const secret of secrets.filter((value) => value !== "")) {
      expect(text).not.toContain(secret);
    }
  });

  it("is for admins only", async () => {
    await expect(
      exportEverything(db, {
        kind: "user",
        userId: "u",
        memberId: admin.kind === "user" ? admin.memberId : null,
        role: "adult",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
