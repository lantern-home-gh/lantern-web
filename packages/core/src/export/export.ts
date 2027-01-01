// export.ts: "Export everything": all of the household's data as one zip an admin downloads, with data.json (every
// table that holds the household's data) and photos/ (each photo's files, recipe photos from M4).

// It is a portable copy for the household, not a backup: the backup is the pg_dump (#69) with the data directory, which
// restores; this is for reading and for moving elsewhere. Password, PIN, token, and link secrets are never in it.

import { mediaKey, Temporal, nowInstant } from "@app/shared";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { recordAudit } from "../audit";
import { photoStore } from "../files/photos";
import { photoName, type FileStore, type StoredName } from "../files/store";
import type { Db } from "../db";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** The export's format marker and version, so a later importer knows what it reads. */
export const EXPORT_FORMAT = { format: "lantern-export", version: 1 } as const;

/**
 * The tables the export leaves out, and why; every other table is in data.json. A test checks that every model is in
 * one list or the other, so a table added later can't be forgotten.
 */
export const EXCLUDED_TABLES: Readonly<Record<string, string>> = {
  Account: "Login credentials: password hashes and provider tokens.",
  Session: "Session tokens.",
  AppToken:
    "The mobile app's sign-in tokens, hashed: credentials, and of no use restored elsewhere.",
  Verification: "One-time verification tokens.",
  DuplicateCheck:
    "When the duplicate products check last ran (AI-7): the worker's own bookkeeping, which a restored household starts afresh.",
  MemberPin: "PIN hashes.",
  SetupToken: "The first-run setup token.",
  TemporaryPassword:
    "When a password the operator's CLI generated stops working: the login's, not the household's.",
  PairingCode: "Short-lived display pairing codes.",
  IdempotencyKey: "Stored outcomes of recent requests, kept for a week to replay retries.",
  WeatherForecast: "A cached weather forecast, fetched again within the hour.",
  UpdateCheck: "The latest release the update check read, read again within 12 hours.",
  LinkKey: "The household's signing key for links: a secret, which the database's backups keep.",
  LinkNonce: "Nonces of linked households' requests, kept ten minutes to refuse replays.",
  LinkInvitation: "Invitations to link, working an hour; only their secrets' hashes are kept.",
  RecipeBoxImport:
    "A record of copying another service's recipe box, its token encrypted; the recipes it made are exported.",
  PushSubscription:
    "Browsers' push addresses and keys: each browser's own, made again when notifications are turned on.",
  PushKey: "The household's VAPID key pair, whose private half signs every push.",
  PushReminder: "Which reminders went to which browsers, kept a month so none goes twice.",
  ReportOutbox:
    "Usage and error reports on their way to Lantern Home (TEL-3): sent within minutes, and of no use restored elsewhere.",
  ReportSender: "When the worker last sent reports and its backoff: the worker's own bookkeeping.",
  BucketMove:
    "How the move of uploaded photos to the storage bucket stands (PHO-2): the worker's own bookkeeping, for this server's bucket.",
  RecipeImportRead:
    "What imports from links read, kept 30 days to compare with the first save and report a correction (FB-5): a working copy, not a household record.",
};

/**
 * Reads everything the household has, without the secrets.
 *
 * @param db - The database.
 * @returns data.json's content.
 */
async function collect(db: Db) {
  const [
    household,
    members,
    memberDashboards,
    calendars,
    calendarDefaultMembers,
    calendarFeeds,
    events,
    eventMembers,
    memberRules,
    memberRuleMembers,
    countdowns,
    countdownMembers,
    outboundFeeds,
    outboundFeedMembers,
    uploadLinks,
    photoUploads,
    lists,
    listItems,
    listItemAssignees,
    listItemComments,
    listCommentLinks,
    aisleKeywords,
    products,
    productKeys,
    productPairs,
    productSplits,
    stores,
    storeCategories,
    chores,
    choreAssignees,
    choreCompletions,
    pointEntries,
    routines,
    routineSteps,
    routineRuns,
    rewards,
    rewardMembers,
    redemptions,
    savingsGoals,
    habits,
    habitLogs,
    mealSlots,
    recipes,
    recipeCooks,
    recipeRatings,
    mealEntries,
    mealEntryMembers,
    mealTemplates,
    listItemRecipes,
    photos,
    albums,
    albumPhotos,
    immichServers,
    inboxMailboxes,
    inboxMessages,
    aiProviders,
    aiImports,
    listSyncs,
    listSyncItems,
    links,
    linkShares,
    linkAlbumShares,
    linkedPhotos,
    budgets,
    budgetViewers,
    budgetCategories,
    budgetPlans,
    budgetEntries,
    budgetEntryParts,
    budgetShares,
    budgetTies,
    budgetSettlements,
    budgetRepeats,
    budgetAccounts,
    budgetImports,
    budgetMerchants,
    budgetMerchantAliases,
    budgetMerchantParts,
    budgetMerchantPreferences,
    budgetMerchantPairs,
    devices,
    deviceElevations,
    users,
    auditLog,
  ] = await Promise.all([
    db.household.findFirst(),
    db.member.findMany({ orderBy: { sortOrder: "asc" } }),
    db.memberDashboard.findMany({ orderBy: { memberId: "asc" } }),
    db.calendar.findMany({ orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] }),
    db.calendarDefaultMember.findMany(),
    // The link is a secret (anyone holding it can read the calendar); its host says where it comes from.
    db.calendarFeed.findMany({ omit: { urlEncrypted: true, resolvedUrlEncrypted: true } }),
    db.event.findMany({ orderBy: { id: "asc" } }),
    db.eventMember.findMany(),
    db.memberRule.findMany({ orderBy: { priority: "asc" } }),
    db.memberRuleMember.findMany(),
    db.countdown.findMany({ orderBy: { createdAt: "asc" } }),
    db.countdownMember.findMany(),
    // A feed's token hash would let anyone with the export test guesses at its link; the link itself is never stored.
    db.outboundFeed.findMany({ omit: { tokenHash: true }, orderBy: { createdAt: "asc" } }),
    db.outboundFeedMember.findMany(),
    // Upload links without their token hashes, as feeds, and the uploads sent through them (their files stay out).
    db.uploadLink.findMany({ omit: { tokenHash: true }, orderBy: { createdAt: "asc" } }),
    db.photoUpload.findMany({ orderBy: { createdAt: "asc" } }),
    // Deleted lists and items too: they are the household's until purged.
    db.list.findMany({ orderBy: { sortOrder: "asc" } }),
    db.listItem.findMany({ orderBy: [{ listId: "asc" }, { sortOrder: "asc" }] }),
    db.listItemAssignee.findMany({ orderBy: [{ listItemId: "asc" }, { memberId: "asc" }] }),
    db.listItemComment.findMany({ orderBy: [{ listItemId: "asc" }, { createdAt: "asc" }] }),
    db.listCommentLink.findMany({ orderBy: [{ commentId: "asc" }, { position: "asc" }] }),
    db.aisleKeyword.findMany({ orderBy: { keyword: "asc" } }),
    // Deleted products too, until purged, as lists are.
    db.product.findMany({ orderBy: { id: "asc" } }),
    db.productKey.findMany({ orderBy: { key: "asc" } }),
    // AI-7's verdicts, so a restored household keeps the pairs an adult kept apart.
    db.productPair.findMany({ orderBy: { id: "asc" } }),
    // LST-12's names judged as several things or one, so a restored household keeps the names an adult kept whole.
    db.productSplit.findMany({ orderBy: { id: "asc" } }),
    // Deleted stores too, as lists are; their layouts go with them.
    db.store.findMany({ orderBy: { sortOrder: "asc" } }),
    db.storeCategory.findMany({ orderBy: [{ storeId: "asc" }, { sortOrder: "asc" }] }),
    // Deleted chores too, until purged, as lists are.
    db.chore.findMany({ orderBy: { createdAt: "asc" } }),
    db.choreAssignee.findMany({ orderBy: [{ choreId: "asc" }, { position: "asc" }] }),
    db.choreCompletion.findMany({ orderBy: { id: "asc" } }),
    db.pointEntry.findMany({ orderBy: { id: "asc" } }),
    // Deleted routines too, until purged, as chores are; their steps and runs go with them.
    db.routine.findMany({ orderBy: { createdAt: "asc" } }),
    db.routineStep.findMany({ orderBy: [{ routineId: "asc" }, { sortOrder: "asc" }] }),
    db.routineRun.findMany({ orderBy: { id: "asc" } }),
    // Deleted rewards too, until purged, as routines are: a redemption may name one.
    db.reward.findMany({ orderBy: { id: "asc" } }),
    db.rewardMember.findMany({ orderBy: [{ rewardId: "asc" }, { memberId: "asc" }] }),
    db.redemption.findMany({ orderBy: { id: "asc" } }),
    db.savingsGoal.findMany({ orderBy: { memberId: "asc" } }),
    // Deleted habits too, until purged, as routines are; their logs go with them.
    db.habit.findMany({ orderBy: { createdAt: "asc" } }),
    db.habitLog.findMany({ orderBy: [{ habitId: "asc" }, { date: "asc" }] }),
    db.mealSlot.findMany({ orderBy: { sortOrder: "asc" } }),
    db.recipe.findMany({ orderBy: { id: "asc" } }),
    db.recipeCook.findMany({ orderBy: { id: "asc" } }),
    db.recipeRating.findMany({ orderBy: [{ recipeId: "asc" }, { memberId: "asc" }] }),
    db.mealEntry.findMany({ orderBy: { id: "asc" } }),
    db.mealEntryMember.findMany(),
    db.mealTemplate.findMany({ orderBy: { id: "asc" } }),
    db.listItemRecipe.findMany(),
    db.photo.findMany({ orderBy: { id: "asc" } }),
    db.album.findMany({ orderBy: { createdAt: "asc" } }),
    db.albumPhoto.findMany({ orderBy: [{ albumId: "asc" }, { addedAt: "asc" }] }),
    // The API key is a secret (anyone holding it reads its user's photos); the address says where they come from.
    db.immichServer.findMany({ omit: { apiKeyEncrypted: true } }),
    // The app password is a secret (anyone holding it reads the mailbox); the server and login say which mailbox it is.
    db.inboxMailbox.findMany({ omit: { passwordEncrypted: true } }),
    db.inboxMessage.findMany({ orderBy: { id: "asc" } }),
    // The API key is a secret (anyone holding it spends the household's credit); the kind and model say which provider.
    db.aiProvider.findMany({ omit: { apiKeyEncrypted: true } }),
    db.aiImport.findMany({ orderBy: { createdAt: "asc" } }),
    // The token is a secret (anyone holding it controls the other service); the address and list say where it goes.
    db.listSync.findMany({ omit: { tokenEncrypted: true }, orderBy: { id: "asc" } }),
    db.listSyncItem.findMany(),
    // Linked households: their names, addresses, and public keys, none of them secret.
    db.link.findMany({ orderBy: { createdAt: "asc" } }),
    db.linkShare.findMany({ orderBy: { createdAt: "asc" } }),
    // The albums it shares, and the photos another household shares here, as listed: ids, captions, and dates.
    db.linkAlbumShare.findMany({ orderBy: { createdAt: "asc" } }),
    db.linkedPhoto.findMany({ orderBy: { createdAt: "asc" } }),
    // Every budget, private ones too: the export is the household's whole data, as the budget's guide says (BUD-1).
    // Deleted transactions and settlements too, as lists are.
    db.budget.findMany({ orderBy: { createdAt: "asc" } }),
    db.budgetViewer.findMany({ orderBy: [{ budgetId: "asc" }, { memberId: "asc" }] }),
    db.budgetCategory.findMany({ orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] }),
    db.budgetPlan.findMany({ orderBy: { id: "asc" } }),
    db.budgetEntry.findMany({ orderBy: { id: "asc" } }),
    // A bill's parts, its total by category (BUD-9).
    db.budgetEntryPart.findMany({ orderBy: [{ entryId: "asc" }, { position: "asc" }] }),
    db.budgetShare.findMany({ orderBy: { id: "asc" } }),
    // Paid back: which incomes pay back which expenses (BUD-10).
    db.budgetTie.findMany({ orderBy: { id: "asc" } }),
    db.budgetSettlement.findMany({ orderBy: { id: "asc" } }),
    db.budgetRepeat.findMany({ orderBy: { id: "asc" } }),
    // Statement accounts with their column mappings, and the imports, undone ones too (BUD-7).
    db.budgetAccount.findMany({ orderBy: { createdAt: "asc" } }),
    db.budgetImport.findMany({ orderBy: { createdAt: "asc" } }),
    // The household's merchants (BUD-9), with every alias (learned ones too: the export is the household's whole), their
    // proportions, each adult's split, and the pairs marked not the same.
    db.budgetMerchant.findMany({ orderBy: { createdAt: "asc" } }),
    db.budgetMerchantAlias.findMany({ orderBy: { createdAt: "asc" } }),
    db.budgetMerchantPart.findMany({ orderBy: [{ merchantId: "asc" }, { categoryId: "asc" }] }),
    db.budgetMerchantPreference.findMany({ orderBy: [{ merchantId: "asc" }, { memberId: "asc" }] }),
    db.budgetMerchantPair.findMany({ orderBy: { createdAt: "asc" } }),
    db.device.findMany({ omit: { tokenHash: true } }),
    db.deviceElevation.findMany(),
    db.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    db.auditLog.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  return {
    household,
    members,
    memberDashboards,
    calendars,
    calendarDefaultMembers,
    calendarFeeds,
    events,
    eventMembers,
    memberRules,
    memberRuleMembers,
    countdowns,
    countdownMembers,
    outboundFeeds,
    outboundFeedMembers,
    uploadLinks,
    photoUploads,
    lists,
    listItems,
    listItemAssignees,
    listItemComments,
    listCommentLinks,
    aisleKeywords,
    products,
    productKeys,
    productPairs,
    productSplits,
    stores,
    storeCategories,
    chores,
    choreAssignees,
    choreCompletions,
    pointEntries,
    routines,
    routineSteps,
    routineRuns,
    rewards,
    rewardMembers,
    redemptions,
    savingsGoals,
    habits,
    habitLogs,
    mealSlots,
    recipes,
    recipeCooks,
    recipeRatings,
    mealEntries,
    mealEntryMembers,
    mealTemplates,
    listItemRecipes,
    photos,
    albums,
    albumPhotos,
    immichServers,
    inboxMailboxes,
    inboxMessages,
    aiProviders,
    aiImports,
    listSyncs,
    listSyncItems,
    links,
    linkShares,
    linkAlbumShares,
    linkedPhotos,
    budgets,
    budgetViewers,
    budgetCategories,
    budgetPlans,
    budgetEntries,
    budgetEntryParts,
    budgetShares,
    budgetTies,
    budgetSettlements,
    budgetRepeats,
    budgetAccounts,
    budgetImports,
    budgetMerchants,
    budgetMerchantAliases,
    budgetMerchantParts,
    budgetMerchantPreferences,
    budgetMerchantPairs,
    devices,
    deviceElevations,
    users,
    auditLog,
  };
}

/** What data.json holds besides its marker. */
export type ExportData = Awaited<ReturnType<typeof collect>>;

/**
 * Exports everything as a zip stream.
 *
 * @param db - The database.
 * @param principal - Who is exporting; a signed-in admin only (`household.export`), never a display, even with a PIN:
 *   the zip holds every private budget (BUD-1).
 * @param now - The time, for the marker and the file name.
 * @returns The stream and the file name to offer.
 * @throws ForbiddenError for anyone but a signed-in admin.
 * Side effects: records `household.export` in the audit log, with how many rows went out.
 */
export async function exportEverything(
  db: Db,
  principal: Principal,
  now: Temporal.Instant = nowInstant(),
): Promise<{ stream: ReadableStream<Uint8Array>; fileName: string }> {
  authorize(principal, "household.export");
  const data = await collect(db);
  await db.$transaction((tx) =>
    recordAudit(tx, {
      principal,
      action: "household.export",
      entity: "household",
      entityId: data.household?.id ?? null,
      diff: {
        members: data.members.length,
        events: data.events.length,
        calendars: data.calendars.length,
      },
    }),
  );
  // A bigint column (the inbox's UIDs, 32-bit unsigned in IMAP, and the budget's amounts) goes out as a decimal string: JSON has no bigint, and
  // JSON.stringify throws on one.
  const json = JSON.stringify(
    { ...EXPORT_FORMAT, exportedAt: now.toString(), ...data },
    (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value),
    2,
  );
  // Only the pictures Lantern keeps itself, here or in its bucket: one Immich or a linked household has is theirs to
  // export, and its row says where it is. A short video's clip goes with its poster's stills (PHO-7).
  const files = data.photos
    .filter((photo) => photo.storage === "local" || photo.storage === "bucket")
    .flatMap((photo) =>
      [
        photo.displayKey,
        photo.thumbKey,
        ...(photo.kind === "video" ? [mediaKey(photo.id, "clip", "mp4")] : []),
      ].map((key) => ({ store: photoStore(photo.storage), key })),
    );
  const chunks = zipChunks(json, files);
  // Pulled, not pushed: the next file is read only as the download takes the last, so a slow client never makes the
  // server hold the whole archive in memory.
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done === true) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
  const day = now.toZonedDateTimeISO("UTC").toPlainDate().toString();
  return { stream, fileName: `lantern-export-${day}.zip` };
}

/**
 * The zip's bytes as they are made: data.json, then each photo file that exists, one at a time, under
 * `photos/<id>/<key>`. Pictures are already compressed, so they are stored, not deflated.
 *
 * @param json - data.json's text.
 * @param files - The photo files the rows name, and where each is.
 * @yields The archive's bytes, in order.
 * @throws The store's error for a file it can't get at, which ends the download: a zip that quietly lacks photos could
 *   be someone's only copy.
 */
async function* zipChunks(
  json: string,
  files: readonly { readonly store: FileStore; readonly key: string }[],
): AsyncGenerator<Uint8Array, void, undefined> {
  const ready: Uint8Array[] = [];
  let failure: Error | null = null;
  // fflate calls back synchronously as entries are pushed; the generator hands the bytes on between pushes.
  const zip = new Zip((error, chunk) => {
    if (error !== null) failure = error;
    else ready.push(chunk);
  });
  function* drain(): Generator<Uint8Array> {
    if (failure !== null) throw failure;
    for (let next = ready.shift(); next !== undefined; next = ready.shift()) yield next;
  }
  const dataEntry = new ZipDeflate("data.json", { level: 6 });
  zip.add(dataEntry);
  dataEntry.push(new TextEncoder().encode(json), true);
  yield* drain();
  const folder = new ZipPassThrough("photos/");
  zip.add(folder);
  folder.push(new Uint8Array(0), true);
  yield* drain();
  for (const { store, key } of files) {
    let name: StoredName;
    try {
      name = photoName(key);
    } catch {
      continue;
    }
    const read = await store.read(name);
    // A row whose file is gone (a restore without the data directory) is skipped; its row is still in data.json. There's
    // no 416 without a range.
    if (read === null || read.status === 416) continue;
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    for await (const chunk of read.body instanceof Uint8Array ? [read.body] : read.body) {
      entry.push(chunk);
      yield* drain();
    }
    entry.push(new Uint8Array(0), true);
    yield* drain();
  }
  zip.end();
  yield* drain();
}
