// recipe-photos.ts: a recipe's cover photo uploaded in the editor: kept when it's sent, then linked by the save.

// An upload links nothing, as an avatar's doesn't (docs/decisions/2013-recipe-photo-upload.md): the editor's Save names
// it, for a new recipe as for one being changed, and a photo no recipe links, never saved or since replaced, goes with
// the purge a day later, as an import's unused photo does.

import { mediaUrl, type RecipePhoto } from "@app/shared";
import type { Db, Tx } from "../db";
import { ForbiddenError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import { receivePhoto, type UploadDeps } from "../photos/pictures";
import type { Principal } from "../principal";

/**
 * Keeps a photo sent for a recipe as a `recipe` photo, for the recipe's next save to link (MEAL-3). The image is judged
 * and kept as an uploaded avatar is (`receivePhoto`), with its own count of 20 an hour per login.
 *
 * Side effects: writes `photos/<id>/` and a `photo` row with `source: recipe`.
 *
 * @param db - The database client.
 * @param principal - Who may change recipes (`activities.write`), signed in: a display has no files to send.
 * @param body - The request's body: the image.
 * @param deps - For tests, as {@link UploadDeps}.
 * @returns The photo, as a recipe carries it.
 * @throws ForbiddenError for a display or without `activities.write`; otherwise as `receivePhoto`.
 */
export async function uploadRecipePhoto(
  db: Db,
  principal: Principal,
  body: ReadableStream<Uint8Array> | null,
  deps: UploadDeps = {},
): Promise<RecipePhoto> {
  // The recipe editor is the app's alone, so a display never sends one, even with an adult's PIN.
  if (principal.kind !== "user") throw new ForbiddenError("A recipe's photo is sent from the app.");
  authorize(principal, "activities.write");
  const photo = await receivePhoto(db, body, {
    ...deps,
    source: "recipe",
    limitKey: `recipe-photo:${principal.userId}`,
  });
  return {
    id: photo.id,
    displayUrl: mediaUrl(photo.displayKey),
    thumbUrl: mediaUrl(photo.thumbKey),
    width: photo.width,
    height: photo.height,
  };
}

/**
 * Checks that a save may link the photo it names: an uploaded or imported recipe photo, still kept, that no other recipe
 * links. One photo belongs to one recipe, since the purge removes a deleted recipe's photo with it.
 * Concurrency: the photo's row is locked first, so two saves naming the same upload take turns, and the second's check,
 * a statement after the first committed, sees the first's link and is refused. The caller takes this lock after the
 * products' and before the recipe's row, the order every recipe write keeps.
 *
 * @param tx - The save's transaction, at read committed.
 * @param photoId - The photo the body names.
 * @param recipeId - The recipe being changed, whose own photo it may already be, or null for a new one.
 * @returns The photo's id.
 * @throws ValidationFailedError `unknown_photo` for any other photo, or one the purge has removed since it was sent.
 *
 * Side effects: locks the photo's row until the transaction ends.
 */
export async function claimRecipePhoto(
  tx: Tx,
  photoId: string,
  recipeId: string | null,
): Promise<string> {
  await tx.$queryRaw`SELECT "id" FROM "photo" WHERE "id" = ${photoId}::uuid FOR UPDATE`;
  const photo = await tx.photo.findFirst({
    where: {
      id: photoId,
      source: "recipe",
      status: "ready",
      deletedAt: null,
      hidden: false,
      recipes: recipeId === null ? { none: {} } : { every: { id: recipeId } },
    },
    select: { id: true },
  });
  if (photo === null) {
    throw new ValidationFailedError("Send the recipe's photo again.", "unknown_photo");
  }
  return photo.id;
}
