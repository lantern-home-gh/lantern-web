// media.ts: whether a picture may be sent: a rendition the photo's row names, or a video's clip, to anyone in the
// household, while the photo is neither hidden nor deleted. source.ts opens it, wherever it's kept.

import { mediaKey, parseMediaKey } from "@app/shared";
import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { authorize, can } from "../permissions";
import type { Principal } from "../principal";
import { openPicture, type OpenedPicture } from "./source";

/**
 * Finds a photo's picture for a media key.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, the contributor included, or a display (`household.read`).
 * @param key - The media key.
 * @returns The picture, unopened: its ETag, and a way to answer a request for it.
 * @throws ForbiddenError for a principal that can't read the household; NotFoundError for a key that isn't one of
 *   a photo's renditions or a video's clip, a missing, deleted, hidden, or unprocessed photo, or a file missing that
 *   Immich doesn't have either.
 */
export async function openMedia(db: Db, principal: Principal, key: string): Promise<OpenedPicture> {
  authorize(principal, "household.read");
  const parsed = parseMediaKey(key);
  if (parsed === null) throw new NotFoundError("There is no such picture.");
  const photo = await db.photo.findFirst({ where: { id: parsed.id } });
  // A missing row has no deletedAt of null, so this covers missing, deleted, and hidden; a photo the sync couldn't
  // render has no files to serve.
  if (photo?.deletedAt !== null || photo.hidden || photo.status !== "ready") {
    throw new NotFoundError("There is no such picture.");
  }
  // A recipe's photo is a household record's (MEAL-3), and so is a list comment's link preview (LST-13), which the
  // contributor doesn't read (APP-5, #629); the library's photos are everyone's.
  if ((photo.source === "recipe" || photo.source === "link") && !can(principal, "records.read")) {
    throw new NotFoundError("There is no such picture.");
  }
  // Only the renditions the row names, and a short video's clip beside them (PHO-7): an original kept for M6 isn't
  // served through this route.
  const clip = photo.kind === "video" && key === mediaKey(photo.id, "clip", "mp4");
  if (key !== photo.displayKey && key !== photo.thumbKey && !clip) {
    throw new NotFoundError("There is no such picture.");
  }
  // Every check is made by now, so nobody who is refused ever makes Lantern open a file or ask another server.
  return openPicture(db, photo, key);
}
