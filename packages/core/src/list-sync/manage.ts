// manage.ts: list syncs as admins manage them: a service's address and token tested, a sync added and removed, and
// one run now; never the token on the way out.

import {
  listSyncErrorCodeSchema,
  nowInstant,
  type ListSyncConnection,
  type ListSyncCreate,
  type ListSyncView,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { deriveKey, encryptSecret } from "../crypto";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { ConflictError, NotFoundError, UnavailableError, ValidationFailedError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { LIST_SYNC_TOKEN_PURPOSE, syncTargetFor } from "./sync";
import type { RemoteList } from "./target";

/** What reaching a service needs: the fetch, and APP_SECRET_KEY for the token's encryption. */
export interface ListSyncDependencies {
  readonly fetch?: typeof fetch;
  /** The environment's by default. */
  readonly secret?: string;
}

/** The columns a sync is shown from: never the token. */
const VIEW_SELECT = {
  id: true,
  listId: true,
  service: true,
  address: true,
  remoteListId: true,
  remoteListName: true,
  lastSyncedAt: true,
  errorCode: true,
  nextSyncAt: true,
  syncStartedAt: true,
  list: { select: { deletedAt: true } },
} as const;

/** A row as {@link VIEW_SELECT} reads it. */
type ViewRow = Prisma.ListSyncGetPayload<{ select: typeof VIEW_SELECT }>;

/**
 * A sync as Settings shows it.
 *
 * @param row - The row, without its token.
 * @returns The sync.
 */
function toView(row: ViewRow): ListSyncView {
  return {
    id: row.id,
    listId: row.listId,
    service: row.service,
    address: row.address,
    remoteListId: row.remoteListId,
    remoteListName: row.remoteListName,
    lastSyncedAt: row.lastSyncedAt === null ? null : toInstant(row.lastSyncedAt),
    errorCode: listSyncErrorCodeSchema.nullable().catch(null).parse(row.errorCode),
    // Due (the worker claims it within a minute) or under way: what Sync now's button waits on. A deleted list's sync
    // has stopped: the worker never claims it, so it would otherwise show as due for good (lists aren't restored).
    syncing:
      row.list.deletedAt === null &&
      (row.syncStartedAt !== null ||
        toInstant(row.nextSyncAt).epochMilliseconds <= nowInstant().epochMilliseconds),
  };
}

/**
 * The address as stored: without a trailing slash, so one server's syncs compare equal.
 *
 * @param address - As entered.
 * @returns The address.
 */
const normalAddress = (address: string) => address.replace(/\/+$/, "");

/**
 * Every sync, the oldest first.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The syncs, without their tokens.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function listListSyncs(db: Db, principal: Principal): Promise<ListSyncView[]> {
  authorize(principal, "settings.manage");
  const rows = await db.listSync.findMany({ orderBy: { createdAt: "asc" }, select: VIEW_SELECT });
  return rows.map(toView);
}

/**
 * Tests an address and token by reading the service's lists, which Settings then offers to mirror into.
 *
 * Network calls: the service's lists.
 *
 * @param principal - Admins only (`settings.manage`).
 * @param input - The service, its address, and the token.
 * @param deps - The fetch.
 * @returns The service's lists.
 * @throws ForbiddenError for anyone but an admin; ValidationFailedError with the service's failure
 *   (`sync_unauthorized`, `sync_unreachable`, ...) when the test fails.
 */
export async function testListSyncConnection(
  principal: Principal,
  input: ListSyncConnection,
  deps: ListSyncDependencies = {},
): Promise<RemoteList[]> {
  authorize(principal, "settings.manage");
  const target = syncTargetFor(
    input.service,
    { address: normalAddress(input.address), token: input.token },
    deps.fetch,
  );
  try {
    return await target.lists();
  } catch (error) {
    // A failed test is the admin's input to fix, as Immich's is: a 422 with the service's code.
    if (!(error instanceof UnavailableError)) throw error;
    throw new ValidationFailedError(error.message, error.code);
  }
}

/**
 * Adds a sync: tests the connection, checks the remote list is one of the service's, and saves it, due at once, so
 * the worker mirrors the list within a minute. The remote list's name is the service's, never the request's.
 *
 * Network calls: the service's lists. Side effects: creates the `list_sync` row with the token encrypted; audits
 * `list_sync.create` with the service, address, and lists, never the token; publishes a `list_sync` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param input - The connection, the Lantern list, and the remote list.
 * @param deps - The fetch and the secret.
 * @returns The sync.
 * @throws ForbiddenError for anyone but an admin; NotFoundError for a list that doesn't exist or is deleted;
 *   ValidationFailedError with the service's code when the test fails, or `sync_not_found` for a remote list it
 *   doesn't have; ConflictError `sync_exists` for a remote list another sync already mirrors into.
 */
export async function createListSync(
  db: Db,
  principal: Principal,
  input: ListSyncCreate,
  deps: ListSyncDependencies = {},
): Promise<ListSyncView> {
  authorize(principal, "settings.manage");
  const list = await db.list.findFirst({ where: { id: input.listId, deletedAt: null } });
  if (list === null) throw new NotFoundError("There is no such list.");
  const remote = (await testListSyncConnection(principal, input, deps)).find(
    (candidate) => candidate.id === input.remoteListId,
  );
  if (remote === undefined) {
    throw new ValidationFailedError("The service has no such list.", "sync_not_found");
  }
  const key = deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", LIST_SYNC_TOKEN_PURPOSE);
  try {
    return await db.$transaction(async (tx) => {
      const row = await tx.listSync.create({
        data: {
          listId: list.id,
          service: input.service,
          address: normalAddress(input.address),
          tokenEncrypted: encryptSecret(key, input.token),
          remoteListId: remote.id,
          remoteListName: remote.name.slice(0, 255),
        },
        select: VIEW_SELECT,
      });
      await recordAudit(tx, {
        principal,
        action: "list_sync.create",
        entity: "list_sync",
        entityId: row.id,
        diff: {
          service: row.service,
          address: row.address,
          listId: row.listId,
          remoteListId: row.remoteListId,
        },
      });
      await publishChange(tx, ["list_sync"], [row.id]);
      return toView(row);
    });
  } catch (error) {
    // Two syncs into one remote list would undo each other's work.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("Another sync already mirrors into that list.", "sync_exists");
    }
    throw error;
  }
}

/**
 * Removes a sync, repeatably. The remote list keeps its items as they were; nothing is removed from the other service.
 *
 * Side effects: deletes the `list_sync` row and its links; audits `list_sync.remove` and publishes a `list_sync`
 * notice when there was one.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param id - The sync.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function removeListSync(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "settings.manage");
  await db.$transaction(async (tx) => {
    const { count } = await tx.listSync.deleteMany({ where: { id } });
    if (count === 0) return;
    await recordAudit(tx, {
      principal,
      action: "list_sync.remove",
      entity: "list_sync",
      entityId: id,
    });
    await publishChange(tx, ["list_sync"], [id]);
  });
}

/**
 * Sync now: brings a sync's next run forward to now, so the worker's next minute runs it, a failing one's backoff
 * included. A deleted list's sync never runs again, so it's refused rather than shown as syncing.
 *
 * Side effects: sets `list_sync.next_sync_at`; audits `list_sync.sync`; publishes a `list_sync` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param id - The sync.
 * @returns The sync, syncing.
 * @throws ForbiddenError for anyone but an admin; NotFoundError for a sync that doesn't exist; ConflictError
 *   `list_deleted` for a deleted list's sync.
 */
export async function syncListSyncNow(
  db: Db,
  principal: Principal,
  id: string,
): Promise<ListSyncView> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    const found = await tx.listSync.findUnique({
      where: { id },
      select: { list: { select: { deletedAt: true } } },
    });
    if (found === null) throw new NotFoundError("There is no such sync.");
    if (found.list.deletedAt !== null) {
      throw new ConflictError("The sync's list is deleted.", "list_deleted");
    }
    const row = await tx.listSync.update({
      where: { id },
      data: { nextSyncAt: fromInstant(nowInstant()) },
      select: VIEW_SELECT,
    });
    await recordAudit(tx, {
      principal,
      action: "list_sync.sync",
      entity: "list_sync",
      entityId: id,
    });
    await publishChange(tx, ["list_sync"], [id]);
    return toView(row);
  });
}
