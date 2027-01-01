// pictures.ts: the avatars, routine pictures, and rewards' pictures Immich has: whether it still does, checked at each
// sync, and none of them shown once Immich is disconnected.

// A picture is marked and never deleted. Immich answers the same for a photo that was deleted and for one the key may
// not see any more, and either can come back (docs/decisions/2165-immich-picture-references.md).

import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { UnavailableError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import type { ImmichAsset, ImmichClient } from "../integrations/immich/client";
import { lockConnection } from "./leave";

/** The pictures that name an Immich photo. */
const IMMICH_PICTURES = {
  source: "picture",
  storage: "immich",
} as const satisfies Prisma.PhotoWhereInput;

/**
 * Checks that Immich still has the photo each picture names, which may be in no chosen album any more. One the sync
 * listed with its preview is known to be there; Immich is asked for any other's thumbnail, as a screen would ask. A
 * thumbnail makes the picture ready, a definite "not found" makes it unavailable, and any other failure says nothing
 * about the photo and changes nothing.
 *
 * Network calls: a thumbnail for each photo not listed, all at once; the client sends a few at a time, and one that
 * waits too long for its turn is left for the next sync. Then Immich's version, when any wasn't found. Side effects: as
 * {@link mark}.
 *
 * @param db - The database client.
 * @param client - The Immich client.
 * @param listed - The photos the sync listed, by asset id.
 */
export async function checkPictures(
  db: Db,
  client: ImmichClient,
  listed: ReadonlyMap<string, { readonly asset: ImmichAsset }>,
): Promise<void> {
  const pictures = await db.photo.findMany({
    where: IMMICH_PICTURES,
    distinct: ["sourceRef"],
    select: { sourceRef: true },
  });
  const there: string[] = [];
  const gone: string[] = [];
  await Promise.all(
    pictures.map(async ({ sourceRef }) => {
      if (sourceRef === null) return;
      try {
        if ((listed.get(sourceRef)?.asset.thumbhash ?? null) === null) {
          await client.openStill(sourceRef, "thumbnail");
        }
        there.push(sourceRef);
      } catch (error) {
        if (!(error instanceof UnavailableError)) throw error;
        if (error.code === "immich_not_found") gone.push(sourceRef);
      }
    }),
  );
  if (gone.length > 0) {
    // A proxy in front of Immich answers 404 for everything while Immich is stopped, which could be since the listing.
    // So only an Immich that still answers is believed, or an update of it would hide every picture for hours.
    try {
      await client.version();
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
      gone.length = 0;
    }
  }
  if (there.length + gone.length === 0) return;
  await db.$transaction(async (tx) => {
    // Disconnected since Immich was asked: disconnecting took every picture, and nothing would take one back again.
    if ((await lockConnection(tx, "share")) === null) return;
    await mark(tx, "ready", { sourceRef: { in: there } });
    await mark(tx, "failed", { sourceRef: { in: gone } });
  });
}

/**
 * Stops showing every picture Immich has, as it's disconnected. The first sync after connecting again brings back those
 * that Immich has.
 *
 * Side effects: as {@link mark}.
 *
 * @param tx - The transaction that disconnects, holding the connection's update lock.
 */
export async function dropPictures(tx: Tx): Promise<void> {
  await mark(tx, "failed", {});
}

/**
 * Marks pictures ready or unavailable, those that aren't yet.
 *
 * Side effects: writes `photo.status` and `error`; notices for everything that can show a picture when any changed,
 * which is rare enough that finding out who uses it isn't worth a query.
 *
 * @param tx - The transaction.
 * @param status - What they become.
 * @param which - Which of Immich's pictures.
 */
async function mark(
  tx: Tx,
  status: "ready" | "failed",
  which: Prisma.PhotoWhereInput,
): Promise<void> {
  const { count } = await tx.photo.updateMany({
    where: { ...which, ...IMMICH_PICTURES, status: { not: status } },
    data: { status, error: status === "ready" ? null : "unavailable" },
  });
  // A request for a reward shows the reward's picture too.
  if (count > 0) await publishChange(tx, ["member", "routine", "reward", "redemption"]);
}
