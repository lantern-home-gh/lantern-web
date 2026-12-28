// status.ts: the integrations status page: every connected service, its last sync, and any error, in one read for
// admins: calendars, feeds, holidays, the weather, Immich, the mailbox, the AI provider, and list syncs.

import {
  aiErrorCodeSchema,
  feedErrorCodeSchema,
  feedProviderOf,
  immichErrorCodeSchema,
  inboxErrorCodeSchema,
  listSyncErrorCodeSchema,
  weatherErrorCodeSchema,
  type IntegrationsStatus,
} from "@app/shared";
import type { Db } from "../db";
import { toInstant } from "../db/dates";
import { parseHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * The status of everything Lantern connects to.
 *
 * @param db - The database client.
 * @param principal - Admins only.
 * @returns Subscribed calendars with their sync state, outbound feeds with their last fetch, holiday calendars, the
 *   weather's last fetch while it is on, the Immich connection, the mailbox with the watcher's last check, the AI
 *   provider and its last duplicate products check, each list sync with its last run, and each linked household
 *   with its last contact. Never a password, a key, or a token.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function getIntegrationsStatus(
  db: Db,
  principal: Principal,
): Promise<IntegrationsStatus> {
  authorize(principal, "settings.manage");
  const [
    subscribed,
    feeds,
    holidays,
    household,
    weather,
    immich,
    inbox,
    ai,
    syncs,
    duplicates,
    links,
  ] = await Promise.all([
    db.calendar.findMany({
      where: { deletedAt: null, kind: "feed", feed: { isNot: null } },
      include: { feed: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    db.outboundFeed.findMany({ where: { revokedAt: null }, orderBy: { createdAt: "asc" } }),
    db.calendar.findMany({
      where: { deletedAt: null, kind: "holiday" },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    db.household.findFirst({ where: { singleton: true }, select: { settings: true } }),
    db.weatherForecast.findFirst({ where: { singleton: true } }),
    immichStatus(db),
    db.inboxMailbox.findUnique({
      where: { singleton: true },
      select: { host: true, username: true, folder: true, lastCheckedAt: true, errorCode: true },
    }),
    db.aiProvider.findUnique({
      where: { singleton: true },
      select: { kind: true, model: true, endpoint: true },
    }),
    db.listSync.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        service: true,
        remoteListName: true,
        lastSyncedAt: true,
        errorCode: true,
        list: { select: { name: true } },
      },
    }),
    db.duplicateCheck.findUnique({ where: { singleton: true } }),
    db.link.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        peerName: true,
        lastContactAt: true,
        shares: { select: { errorCode: true } },
        albumShares: { select: { errorCode: true } },
      },
    }),
  ]);
  const weatherOn = household !== null && parseHouseholdSettings(household.settings).weather;
  return {
    calendars: subscribed.flatMap((row) =>
      row.feed === null
        ? []
        : [
            {
              id: row.id,
              name: row.name,
              provider: feedProviderOf(row.feed.host),
              host: row.feed.host,
              intervalMinutes: row.feed.intervalMinutes,
              lastSyncedAt:
                row.feed.lastSyncedAt === null ? null : toInstant(row.feed.lastSyncedAt),
              nextSyncAt: toInstant(row.feed.nextSyncAt),
              errorCode: feedErrorCodeSchema.nullable().catch(null).parse(row.feed.errorCode),
            },
          ],
    ),
    feeds: feeds.map((row) => ({
      id: row.id,
      name: row.name,
      lastFetchedAt: row.lastFetchedAt === null ? null : toInstant(row.lastFetchedAt),
    })),
    holidays: holidays.map((row) => ({
      id: row.id,
      name: row.name,
      country: row.holidayCountry ?? "",
      region: row.holidayRegion,
    })),
    weather: weatherOn
      ? {
          lastFetchedAt: weather?.fetchedAt == null ? null : toInstant(weather.fetchedAt),
          nextAttemptAt: weather === null ? null : toInstant(weather.nextAttemptAt),
          errorCode: weatherErrorCodeSchema
            .nullable()
            .catch(null)
            .parse(weather?.errorCode ?? null),
        }
      : null,
    immich,
    inbox:
      inbox === null
        ? null
        : {
            host: inbox.host,
            username: inbox.username,
            folder: inbox.folder,
            lastCheckedAt: inbox.lastCheckedAt === null ? null : toInstant(inbox.lastCheckedAt),
            errorCode: inboxErrorCodeSchema.nullable().catch(null).parse(inbox.errorCode),
          },
    ai: ai === null ? null : { kind: ai.kind, model: ai.model, host: hostOf(ai.endpoint) },
    // A code that isn't the provider's own reads as unreachable: the check failed to reach a usable answer.
    duplicates:
      ai === null || duplicates === null
        ? null
        : {
            checkedAt: duplicates.checkedAt === null ? null : toInstant(duplicates.checkedAt),
            errorCode:
              duplicates.errorCode === null
                ? null
                : (aiErrorCodeSchema.safeParse(duplicates.errorCode).data ?? "ai_unreachable"),
          },
    listSyncs: syncs.map((row) => ({
      id: row.id,
      service: row.service,
      listName: row.list.name,
      remoteListName: row.remoteListName,
      lastSyncedAt: row.lastSyncedAt === null ? null : toInstant(row.lastSyncedAt),
      errorCode: listSyncErrorCodeSchema.nullable().catch(null).parse(row.errorCode),
    })),
    // A share failing means the other household isn't answering, whichever share it is, as on the link's own view.
    links: links.map((row) => ({
      id: row.id,
      peerName: row.peerName,
      lastContactAt: row.lastContactAt === null ? null : toInstant(row.lastContactAt),
      errorCode: [...row.shares, ...row.albumShares].some((share) => share.errorCode !== null)
        ? ("link_unreachable" as const)
        : null,
    })),
  };
}

// An OpenAI-compatible server's host, for the page to name; Anthropic's API has no endpoint of its own.
function hostOf(endpoint: string | null): string | null {
  if (endpoint === null) return null;
  try {
    return new URL(endpoint).host;
  } catch {
    return null;
  }
}

/**
 * Immich's entry: the connection, how many albums are linked from it, its last sync, and its error.
 *
 * @param db - The database client.
 * @returns The entry, or null while Immich isn't connected.
 */
async function immichStatus(db: Db): Promise<IntegrationsStatus["immich"]> {
  const [server, albums] = await Promise.all([
    db.immichServer.findUnique({
      where: { singleton: true },
      select: { address: true, lastSyncedAt: true, nextSyncAt: true, errorCode: true },
    }),
    db.album.count({ where: { immichAlbumId: { not: null }, deletedAt: null } }),
  ]);
  if (server === null) return null;
  return {
    address: server.address,
    albums,
    lastSyncedAt: server.lastSyncedAt === null ? null : toInstant(server.lastSyncedAt),
    nextSyncAt: toInstant(server.nextSyncAt),
    errorCode: immichErrorCodeSchema.nullable().catch(null).parse(server.errorCode),
  };
}
