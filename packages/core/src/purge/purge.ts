// purge.ts: forgetting what was deleted long enough ago, once a day.

// Rows soft-deleted over 30 days ago (kept that long so an undo or a late offline replay still finds them), the photos
// of recipes deleted that long, pictures nothing uses after a day, and files no row names any more, or a hidden photo's. Recipes keep their rows, since meal entries refer to
// them (docs/decisions/258-purge.md, 419-products-backfill.md).

import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Temporal, nowInstant } from "@app/shared";
import { purgeArchivedMerchants } from "../budget/merchants";
import { sweepReceipts } from "../budget/receipts";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { photoDirectory, photoStore } from "../files/photos";
import { removeAfterCommit } from "../files/removals";
import { photoFolder } from "../files/store";
import type { Photo } from "../generated/prisma/client";
import { purgeImportReads } from "../meals/import-reads";

/** How long a soft-deleted row is kept: 30 days, in hours, since an instant has no calendar to count days by. */
const KEEP_DELETED = { hours: 30 * 24 } as const;
/** How long a recipe photo nothing refers to is kept: an import may be linking it, or a member undoing a removal. */
const KEEP_UNREFERENCED = { hours: 24 } as const;
/** How long files without a row, and half-written files, are kept: a photo is written before its row. */
const KEEP_STRAY = { hours: 1 } as const;

/** The job this is, for a report of files it couldn't remove. */
const JOB = "purge-deleted";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What a purge removed. */
export interface PurgeCounts {
  readonly listItems: number;
  /** Comments deleted over 30 days ago from items that are still there (LST-13). */
  readonly listComments: number;
  readonly lists: number;
  readonly mealEntries: number;
  readonly products: number;
  /** Transactions deleted over 30 days ago, with their shares (BUD-3). */
  readonly budgetEntries: number;
  /** Merchants archived over 30 days ago that no transaction names (BUD-9). */
  readonly budgetMerchants: number;
  readonly recipePhotos: number;
  readonly unreferencedPhotos: number;
  /** Pictures that no member, no live routine's step, and no live reward uses. */
  readonly pictures: number;
  /** Link previews' pictures that no live comment's link uses (LST-13). */
  readonly linkPictures: number;
  readonly libraryPhotos: number;
  readonly albums: number;
  /** Reminders sent over 30 days ago, which no run looks back that far for. */
  readonly pushReminders: number;
  /** Subscriptions made with a key pair an admin replaced over 30 days ago, which no browser came back for (#1942). */
  readonly replacedSubscriptions: number;
  /** AI imports started over 30 days ago, with the material they read (AI-2). */
  readonly aiImports: number;
  /** What imports from links read over 30 days ago, compared or not (FB-5). */
  readonly importReads: number;
  readonly strayDirectories: number;
  readonly partialFiles: number;
  /** Files of AI imports no longer waiting to be read (AI-2), left by a run that died or an upload that failed. */
  readonly importFiles: number;
  /** Receipts no transaction names (BUD-8): a purged transaction's, or a copy an apply that failed left. */
  readonly receipts: number;
}

/** What's read of a photo before its row goes: nothing says afterwards where its files were. */
const DROPPED = { id: true, storage: true } as const satisfies Partial<Record<keyof Photo, true>>;

/**
 * Deletes photo rows and their files. Files that can't be removed stay, and the rest of the purge goes on: the next
 * nights' sweep finds them without a row. TODO(#2190): a bucket has no sweep yet, so those stay there.
 *
 * @param db - The database client.
 * @param photos - The photos, as {@link DROPPED} reads them.
 * @param env - The environment, for the photo directory.
 * @returns How many rows went.
 */
async function dropPhotos(
  db: Db,
  photos: readonly Pick<Photo, keyof typeof DROPPED>[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  if (photos.length === 0) return 0;
  // The rows first: a recipe still pointing at one is unlinked by the foreign key (SET NULL), and the files go after.
  const { count } = await db.photo.deleteMany({
    where: { id: { in: photos.map(({ id }) => id) } },
  });
  await removeAfterCommit(
    db,
    JOB,
    photos.map(
      ({ id, storage }) =>
        () =>
          photoStore(storage, env).remove(photoFolder(id)),
    ),
  );
  return count;
}

/**
 * When a file or directory was last changed.
 *
 * @param file - Its path.
 * @returns The instant, or null when it is gone.
 */
async function changedAt(file: string): Promise<Temporal.Instant | null> {
  const info = await stat(file).catch(() => null);
  return info === null ? null : Temporal.Instant.fromEpochMilliseconds(Math.floor(info.mtimeMs));
}

/**
 * Removes photo directories no row names, or a hidden photo's, and `.partial` files left by an interrupted write, once
 * they are an hour old (a photo's files are written before its row). Hiding deletes a photo's files itself; this takes
 * those a failed delete left, and those of photos hidden before hiding deleted them (#1209).
 *
 * @param db - The database client.
 * @param now - The current instant.
 * @param env - The environment, for the photo directory.
 * @returns How many directories and partial files went.
 */
async function sweepFiles(
  db: Db,
  now: Temporal.Instant,
  env: Readonly<Record<string, string | undefined>>,
): Promise<{ strayDirectories: number; partialFiles: number }> {
  const root = photoDirectory(env);
  const cutoff = now.subtract(KEEP_STRAY);
  const old = (at: Temporal.Instant | null) =>
    at !== null && Temporal.Instant.compare(at, cutoff) < 0;
  const names = (await readdir(root).catch(() => [] as string[])).filter((name) => UUID.test(name));
  const known = new Set(
    (
      await db.photo.findMany({ where: { id: { in: names }, hidden: false }, select: { id: true } })
    ).map((row) => row.id),
  );
  let strayDirectories = 0;
  let partialFiles = 0;
  // Each looks at its age as its turn comes: the ones before it can take a while, and a photo may be written meanwhile.
  const removals: (() => Promise<void>)[] = [];
  for (const name of names) {
    const directory = path.join(root, name);
    if (!known.has(name)) {
      removals.push(async () => {
        if (!old(await changedAt(directory))) return;
        await rm(directory, { recursive: true, force: true });
        strayDirectories += 1;
      });
      continue;
    }
    for (const file of await readdir(directory).catch(() => [] as string[])) {
      const full = path.join(directory, file);
      if (!file.endsWith(".partial")) continue;
      removals.push(async () => {
        if (!old(await changedAt(full))) return;
        await rm(full, { force: true });
        partialFiles += 1;
      });
    }
  }
  await removeAfterCommit(db, JOB, removals);
  return { strayDirectories, partialFiles };
}

/**
 * Removes AI imports' files that nothing will read: a day old and not waiting in a queued import (a run removes its
 * own file, so these are left by a run that died or an upload whose row was never saved) or kept by a ready one for
 * its receipt's spending (BUD-8, until applied or purged with its import), and `.partial` files an hour old.
 *
 * @param db - The database client.
 * @param now - The current instant.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns How many files went.
 */
async function sweepImportFiles(
  db: Db,
  now: Temporal.Instant,
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const root = path.join(env.APP_DATA_DIR ?? "/data", "imports");
  const files = await readdir(root).catch(() => [] as string[]);
  // A file is named after its import (`<id>.<ext>`); a queued import also names it as its input.
  const ids = files
    .map((file) => file.split(".")[0] ?? "")
    .filter((id) => /^[0-9a-f-]{36}$/.test(id));
  const waiting = await db.aiImport.findMany({
    where: { status: { in: ["queued", "ready"] }, id: { in: ids } },
    select: { id: true },
  });
  const queued = new Set(waiting.map((row) => row.id));
  let removed = 0;
  for (const file of files) {
    const keep = file.endsWith(".partial") ? KEEP_STRAY : KEEP_UNREFERENCED;
    const at = await changedAt(path.join(root, file));
    if (
      (!file.endsWith(".partial") && queued.has(file.split(".")[0] ?? "")) ||
      at === null ||
      Temporal.Instant.compare(at, now.subtract(keep)) >= 0
    ) {
      continue;
    }
    await rm(path.join(root, file), { force: true });
    removed += 1;
  }
  return removed;
}

/**
 * Purges what was deleted long enough ago, and files no row names.
 *
 * @param db - The database client.
 * @param options - The current instant and the environment, for tests.
 * @param options.now - Now; the real one by default.
 * @param options.env - The environment, for the photo directory; the process's by default.
 * @returns What was removed.
 *
 * Side effects: deletes `list_item`, `list_item_comment`, `list`, `meal_entry` (with their links), `product` (with its keys, if any),
 * `album` (with its links), `photo` rows (recipes' and the library's), unlinking recipes from their photos, and `ai_import`
 * and `recipe_import_read` rows a month old;
 * deletes photo files and directories, and AI imports' files no import waits on, under APP_DATA_DIR.
 */
export async function purgeDeleted(
  db: Db,
  options: {
    readonly now?: Temporal.Instant;
    readonly env?: Readonly<Record<string, string | undefined>>;
  } = {},
): Promise<PurgeCounts> {
  const now = options.now ?? nowInstant();
  const env = options.env ?? process.env;
  const deletedBefore = { lt: fromInstant(now.subtract(KEEP_DELETED)) };
  // Items before lists, so the counts say what each rule removed; a list's remaining items cascade with it.
  const listItems = (await db.listItem.deleteMany({ where: { deletedAt: deletedBefore } })).count;
  const lists = (await db.list.deleteMany({ where: { deletedAt: deletedBefore } })).count;
  const listComments = (
    await db.listItemComment.deleteMany({ where: { deletedAt: deletedBefore } })
  ).count;
  const mealEntries = (await db.mealEntry.deleteMany({ where: { deletedAt: deletedBefore } }))
    .count;
  // LST-10: a merged or deleted product's items and recipe lines moved or lost the link when it went, and its keys
  // with them, so nothing names it.
  const products = (await db.product.deleteMany({ where: { deletedAt: deletedBefore } })).count;
  // BUD-3: a deleted transaction's shares cascade with it.
  const budgetEntries = (await db.budgetEntry.deleteMany({ where: { deletedAt: deletedBefore } }))
    .count;
  // BUD-9: after the transactions, so a merchant only a purged transaction named goes in the same run.
  const budgetMerchants = await purgeArchivedMerchants(db, deletedBefore.lt);
  const ofDeletedRecipes = await db.photo.findMany({
    where: { source: "recipe", recipes: { some: { deletedAt: deletedBefore } } },
    select: DROPPED,
  });
  const recipePhotos = await dropPhotos(db, ofDeletedRecipes, env);
  const unreferenced = await db.photo.findMany({
    where: {
      source: "recipe",
      recipes: { none: {} },
      createdAt: { lt: fromInstant(now.subtract(KEEP_UNREFERENCED)) },
    },
    select: DROPPED,
  });
  const unreferencedPhotos = await dropPhotos(db, unreferenced, env);
  // PHO-1: a picture that no member's avatar, no live routine's step, and no live reward uses goes after a day, as an
  // unused recipe photo does; a deleted routine's steps and a deleted reward lose theirs (SET NULL).
  const unusedPictures = await db.photo.findMany({
    where: {
      source: "picture",
      avatarOf: { none: {} },
      routineSteps: { none: { routine: { deletedAt: null } } },
      rewards: { none: { deletedAt: null } },
      createdAt: { lt: fromInstant(now.subtract(KEEP_UNREFERENCED)) },
    },
    select: DROPPED,
  });
  const pictures = await dropPhotos(db, unusedPictures, env);
  // LST-13: a link preview's picture goes a day after its comment does, or its item for good; a deleted comment never
  // comes back, while a deleted item can, with its comments still live.
  const unusedLinkPictures = await db.photo.findMany({
    where: {
      source: "link",
      commentLinks: { none: { comment: { deletedAt: null } } },
      createdAt: { lt: fromInstant(now.subtract(KEEP_UNREFERENCED)) },
    },
    select: DROPPED,
  });
  const linkPictures = await dropPhotos(db, unusedLinkPictures, env);
  // PHO-4: a library photo deleted that long ago goes with its files, except a hidden one's row from Immich or a linked
  // household: it stays for good, so the photo is still hidden if it comes back to an album (its files went when it was
  // hidden).
  const deletedLibrary = await db.photo.findMany({
    where: {
      source: { not: "recipe" },
      deletedAt: deletedBefore,
      NOT: { source: { in: ["immich", "linked"] }, hidden: true },
    },
    select: DROPPED,
  });
  const libraryPhotos = await dropPhotos(db, deletedLibrary, env);
  // PHO-5: an album deleted that long ago goes, and its links to photos with it; the photos stay.
  const albums = (await db.album.deleteMany({ where: { deletedAt: deletedBefore } })).count;
  const files = await sweepFiles(db, now, env);
  // APP-4: a reminder's record keeps it from going twice; a month on, no run looks back that far.
  const { count: pushReminders } = await db.pushReminder.deleteMany({
    where: { sentAt: { lt: fromInstant(now.subtract(KEEP_DELETED)) } },
  });
  // #1942: a subscription made with a replaced key pair waits for its browser to take its prefs; a month on, it's gone.
  const { count: replacedSubscriptions } = await db.pushSubscription.deleteMany({
    where: { keyReplacedAt: { lt: fromInstant(now.subtract(KEEP_DELETED)) } },
  });
  // AI-2: an import's material (a pasted newsletter, an email) and proposals go a month on, applied or not; what was
  // applied lives on as the household's own records.
  const { count: aiImports } = await db.aiImport.deleteMany({
    where: { createdAt: { lt: fromInstant(now.subtract(KEEP_DELETED)) } },
  });
  return {
    listItems,
    listComments,
    lists,
    mealEntries,
    products,
    budgetEntries,
    budgetMerchants,
    recipePhotos,
    unreferencedPhotos,
    pictures,
    linkPictures,
    libraryPhotos,
    albums,
    pushReminders,
    replacedSubscriptions,
    aiImports,
    // FB-5: what an import read is kept only for comparing its first save and reporting a correction.
    importReads: await purgeImportReads(db, now),
    ...files,
    importFiles: await sweepImportFiles(db, now, env),
    // After the transactions above, so a purged transaction's receipt goes in the same run.
    receipts: await sweepReceipts(db, now, env),
  };
}
