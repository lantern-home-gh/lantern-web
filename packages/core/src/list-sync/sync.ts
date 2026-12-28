// sync.ts: list sync's runs: a sync's remote list made to match its Lantern list, the worker's minute check of
// which syncs are due, and the backoff while one fails.

import {
  itemAssignees,
  itemText,
  listLabels,
  listSyncErrorCodeSchema,
  nowInstant,
  type ListSyncService,
  type ListTimeFormat,
  type ListWords,
  type Temporal,
} from "@app/shared";
import { publishChange } from "../changes";
import { decryptSecret, deriveKey } from "../crypto";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { NotFoundError, UnavailableError } from "../errors";
import { createGrocyTarget } from "../integrations/grocy/client";
import { createHomeAssistantTarget } from "../integrations/home-assistant/client";
import { createMealieTarget } from "../integrations/mealie/client";
import { readList } from "../lists/board";
import type { Logger } from "../logger";
import { matchAdded, planMirror, type WantedItem } from "./mirror";
import type { SyncTarget } from "./target";

/** The key purpose for sync tokens (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
export const LIST_SYNC_TOKEN_PURPOSE = "list-sync-token";

/** How often a healthy sync runs with no change in Lantern, to overwrite changes made in the other service. */
export const LIST_SYNC_SWEEP_MINUTES = 15;

/** The longest wait between tries while a sync fails. */
const MAX_BACKOFF_MINUTES = 4 * 60;

/** How long a claimed sync keeps another run off; a run that died lets go after it. */
const CLAIM_MINUTES = 10;

/** A service's address and token, for its target. */
export interface SyncConnection {
  readonly address: string;
  readonly token: string;
}

export interface ListSyncOptions {
  /** The worker's translator, for each item's words (`listLabels`), as the list's text export words them. */
  readonly words: ListWords;
  /** The household's locale, for amounts and dates. */
  readonly locale: string;
  /** The household's clock, for a to-do's due time. */
  readonly timeFormat: ListTimeFormat;
  /** APP_SECRET_KEY, which the tokens' encryption comes from; the environment's by default. */
  readonly secret?: string;
  readonly fetch?: typeof fetch;
  /** The run's time; now by default. */
  readonly now?: Temporal.Instant;
  readonly logger?: Logger;
  /** Makes a service's target; tests pass their own. */
  readonly targetFor?: (service: ListSyncService, connection: SyncConnection) => SyncTarget | null;
}

/** What a run did, or why it didn't. */
export interface ListSyncResult {
  readonly outcome: "synced" | "failed";
  readonly added: number;
  readonly updated: number;
  readonly removed: number;
}

/**
 * The target for each service.
 *
 * @param service - The service.
 * @param connection - Its address and token.
 * @param doFetch - The fetch.
 * @returns The target.
 */
export function syncTargetFor(
  service: ListSyncService,
  connection: SyncConnection,
  doFetch: typeof fetch | undefined,
): SyncTarget {
  if (service === "home_assistant") {
    return createHomeAssistantTarget(connection, { fetch: doFetch });
  }
  if (service === "grocy") return createGrocyTarget(connection, { fetch: doFetch });
  return createMealieTarget(connection, { fetch: doFetch });
}

/**
 * Makes one sync's remote list match its Lantern list (`planMirror`): removes, then changes, then adds, and saves which
 * remote item each Lantern item is. A service that doesn't answer an add with the new item's id (Home Assistant) is
 * read again, and the new items are matched to the added ones by their text (`matchAdded`). A run that fails part way
 * leaves its links as they were; the next run takes over the remote items made meanwhile by their text, so nothing is
 * added twice.
 *
 * Network calls: the remote list, each change to it, and the list again after adds that gave no id. Side effects:
 * replaces the sync's `list_sync_item` links; records its outcome on its `list_sync` row (the last sync, the error,
 * the next try); publishes a `list_sync` notice.
 *
 * @param db - The database client.
 * @param id - The sync.
 * @param options - The words, the secret, the fetch, the time, and the logger.
 * @returns What it did, or null for a sync that's gone, a deleted list's, or one a test's `targetFor` has no target for.
 * @throws Whatever isn't the service's failure: a database error, a sync removed during the run (its links' insert),
 *   or NotFoundError for a list deleted during it. {@link syncDueLists} catches these per sync.
 */
export async function syncListSync(
  db: Db,
  id: string,
  options: ListSyncOptions,
): Promise<ListSyncResult | null> {
  const now = options.now ?? nowInstant();
  const row = await db.listSync.findUnique({
    where: { id },
    include: { list: { select: { deletedAt: true } } },
  });
  if (row?.list.deletedAt !== null) return null;
  let token: string;
  try {
    token = decryptSecret(
      deriveKey(options.secret ?? process.env.APP_SECRET_KEY ?? "", LIST_SYNC_TOKEN_PURPOSE),
      row.tokenEncrypted,
    );
  } catch {
    // APP_SECRET_KEY changed since the token was saved: the admin enters it again, as for a refused one.
    await recordOutcome(db, row, "sync_unauthorized", now);
    return { outcome: "failed", added: 0, updated: 0, removed: 0 };
  }
  const connection = { address: row.address, token };
  const target = options.targetFor
    ? options.targetFor(row.service, connection)
    : syncTargetFor(row.service, connection, options.fetch);
  if (target === null) return null;
  try {
    const done = await mirror(db, row, target, options);
    await recordOutcome(db, row, null, now);
    return { outcome: "synced", ...done };
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    const code = listSyncErrorCodeSchema.catch("sync_unreachable").parse(error.code);
    options.logger?.warn({ syncId: id, code, failures: row.failures + 1 }, "List sync failed");
    await recordOutcome(db, row, code, now);
    return { outcome: "failed", added: 0, updated: 0, removed: 0 };
  }
}

/**
 * The mirror itself, for {@link syncListSync}.
 *
 * @param db - The database client.
 * @param row - The sync.
 * @param row.id - Its id.
 * @param row.listId - Its Lantern list.
 * @param row.remoteListId - Its remote list.
 * @param target - The service.
 * @param options - The words.
 * @returns How many items it added, changed, and removed there.
 * @throws UnavailableError when the service fails.
 */
async function mirror(
  db: Db,
  row: { readonly id: string; readonly listId: string; readonly remoteListId: string },
  target: SyncTarget,
  options: ListSyncOptions,
): Promise<Omit<ListSyncResult, "outcome">> {
  const list = await readList(db, row.listId);
  const people = [...new Set(list.items.flatMap((item) => itemAssignees(item)))];
  const members = await db.member.findMany({
    where: { id: { in: people } },
    select: { id: true, name: true },
  });
  const labels = listLabels(
    options.words,
    options.locale,
    options.timeFormat,
    new Map(members.map((member) => [member.id, member.name])),
  );
  const wanted: WantedItem[] = list.items.map((item) => ({
    itemId: item.id,
    summary: itemText(item, list.type, labels),
    done: item.checked,
  }));
  const links = await db.listSyncItem.findMany({ where: { syncId: row.id } });
  const remote = await target.items(row.remoteListId);
  const plan = planMirror(
    wanted,
    remote,
    new Map(links.map((link) => [link.itemId, link.remoteId])),
  );
  for (const remoteId of plan.removes) await target.remove(row.remoteListId, remoteId);
  for (const { remoteId, item } of plan.updates) {
    await target.update(row.remoteListId, remoteId, { summary: item.summary, done: item.done });
  }
  const after = new Map(plan.kept);
  const unnamed: WantedItem[] = [];
  for (const item of plan.adds) {
    const remoteId = await target.add(row.remoteListId, item.summary);
    if (remoteId === null) unnamed.push(item);
    // A service that merges an add into an item it has (Mealie, for the same text) answers with that item's id: the
    // Lantern item linked to it first keeps it, so no two share one, and the other is added again at the next run.
    else if (![...after.values()].includes(remoteId)) after.set(item.itemId, remoteId);
  }
  if (unnamed.length > 0) {
    const known = new Set([...remote.map((item) => item.id), ...after.values()]);
    const found = matchAdded(unnamed, known, await target.items(row.remoteListId));
    for (const [itemId, remoteId] of found) after.set(itemId, remoteId);
  }
  // The links as they now stand, whole: an item deleted in Lantern, or a remote item removed, leaves none.
  await db.$transaction([
    db.listSyncItem.deleteMany({ where: { syncId: row.id } }),
    db.listSyncItem.createMany({
      data: [...after].map(([itemId, remoteId]) => ({ syncId: row.id, itemId, remoteId })),
    }),
  ]);
  return { added: plan.adds.length, updated: plan.updates.length, removed: plan.removes.length };
}

/**
 * Records how a run ended, and that none is under way. A success clears the error and is next due in 15 minutes, or
 * sooner when the list changes (`syncDueLists`). A failure records its code, and the next try is 15 minutes on,
 * doubling with each failure in a row up to four hours, so a service down for a while costs few requests.
 *
 * @param db - The database client.
 * @param row - The sync, with its failures in a row before this run.
 * @param row.id - Its id.
 * @param row.failures - Its failures in a row.
 * @param code - Why this run failed, or null when it didn't.
 * @param now - The run's time, which is the last sync on success: a change made during the run is newer, so it is
 *   synced at the next minute.
 */
async function recordOutcome(
  db: Db,
  row: { readonly id: string; readonly failures: number },
  code: string | null,
  now: Temporal.Instant,
): Promise<void> {
  const failures = code === null ? 0 : row.failures + 1;
  const minutes =
    code === null
      ? LIST_SYNC_SWEEP_MINUTES
      : Math.min(MAX_BACKOFF_MINUTES, LIST_SYNC_SWEEP_MINUTES * 2 ** (failures - 1));
  await db.$transaction(async (tx) => {
    // updateMany: a sync removed during the run has nothing to record.
    await tx.listSync.updateMany({
      where: { id: row.id },
      data: {
        failures,
        errorCode: code,
        nextSyncAt: fromInstant(now.add({ minutes })),
        syncStartedAt: null,
        ...(code === null ? { lastSyncedAt: fromInstant(now) } : {}),
      },
    });
    // Settings shows each sync's last run and its error.
    await publishChange(tx, ["list_sync"], [row.id]);
  });
}

/**
 * Runs the syncs that are due, one at a time: those whose sweep or backoff time has come, and healthy ones whose list
 * or items changed since their last sync, so a change reaches the other service within a minute. A failing sync
 * waits out its backoff whatever changes. Each is claimed first, in the statement that picks it, so a slow run
 * overlapping the next minute's never runs one twice at once. A run that throws is let go ({@link letGo}) and the
 * batch goes on, so one sync's crash never strands the others the statement claimed.
 *
 * @param db - The database client.
 * @param options - As for {@link syncListSync}.
 * @returns What each run that finished did.
 * @throws A database error from the claim itself. Network calls and side effects: as {@link syncListSync}; logs each
 *   run that threw.
 */
export async function syncDueLists(db: Db, options: ListSyncOptions): Promise<ListSyncResult[]> {
  const now = options.now ?? nowInstant();
  const at = fromInstant(now);
  const claimed = await db.$queryRaw<{ id: string }[]>`
    UPDATE list_sync s SET sync_started_at = ${at}
    WHERE (s.sync_started_at IS NULL OR s.sync_started_at <= ${fromInstant(now.subtract({ minutes: CLAIM_MINUTES }))})
      AND EXISTS (SELECT 1 FROM list l WHERE l.id = s.list_id AND l.deleted_at IS NULL)
      AND (
        s.next_sync_at <= ${at}
        OR (s.failures = 0 AND s.last_synced_at IS NOT NULL AND (
          EXISTS (SELECT 1 FROM list l WHERE l.id = s.list_id AND l.updated_at > s.last_synced_at)
          OR EXISTS (SELECT 1 FROM list_item i WHERE i.list_id = s.list_id AND i.updated_at > s.last_synced_at)
        ))
      )
    RETURNING s.id`;
  const results: ListSyncResult[] = [];
  for (const { id } of claimed) {
    try {
      const result = await syncListSync(db, id, { ...options, now });
      if (result !== null) results.push(result);
    } catch (error) {
      await letGo(db, id, error, options.logger);
    }
  }
  return results;
}

/**
 * Lets go of a sync whose run threw something other than the service's failure, for {@link syncDueLists}. Its claim
 * is cleared at once rather than left to lapse after ten minutes, so it's tried again the next minute it's due. A
 * sync removed during its run (nothing left to clear), or whose list was deleted during it (never claimed again), is
 * simply gone and logs nothing; anything else is logged as an error.
 *
 * Side effects: clears the sync's `list_sync.sync_started_at`; logs the error.
 *
 * @param db - The database client.
 * @param id - The sync.
 * @param error - What its run threw.
 * @param logger - Where the error goes.
 */
async function letGo(
  db: Db,
  id: string,
  error: unknown,
  logger: Logger | undefined,
): Promise<void> {
  // When the database itself is failing, clearing fails too: the claim then lapses after ten minutes, and the run's
  // own error, most likely the same failure, is the one logged.
  const gone = await db.listSync.updateMany({ where: { id }, data: { syncStartedAt: null } }).then(
    ({ count }) => count === 0,
    () => false,
  );
  if (gone || error instanceof NotFoundError) return;
  logger?.error({ err: error, syncId: id }, "List sync crashed");
}
