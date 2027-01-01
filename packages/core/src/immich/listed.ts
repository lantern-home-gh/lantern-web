// listed.ts: what a photo Immich listed means for its row here: whether Immich has made its pictures yet, the row of a
// new one, and a known one's row brought up to date.

// Nothing of a photo is downloaded, so a row is only made, or made ready, once Immich can answer for it. A device keeps
// a picture under its address for a year, which is why a picture from too early matters so much
// (docs/decisions/2166-immich-list-only.md).

import { mediaKey, type Temporal } from "@app/shared";
import { fromInstant } from "../db/dates";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import type { ImmichAsset } from "../integrations/immich/client";

/** How long after its last change in Immich a photo that waits for its pictures brings the next sync forward. */
const SOON_MINUTES = 60;

/**
 * How long after its last change in Immich a new clip waits. Immich plays the file as it was sent until it has encoded
 * it, and a browser may not play that. Nothing in its answer says whether a clip is still to be encoded, or needs no
 * encoding at all.
 */
const CLIP_MINUTES = 10;

/**
 * How long after its last change in Immich a replaced file's preview is taken to be the new one when its hash doesn't
 * say so: the new picture may look the same, or the old one's hash was never read.
 */
const PREVIEW_MINUTES = 24 * 60;

/** The longest caption kept, in characters (code points), as the column counts them. */
const MAX_CAPTION = 500;

/** What the sync reads of a photo it holds: enough to link it, and to see what changed in Immich (#684). */
export const KNOWN = {
  id: true,
  sourceRef: true,
  storage: true,
  status: true,
  error: true,
  kind: true,
  durationMs: true,
  width: true,
  height: true,
  displaySize: true,
  bytes: true,
  caption: true,
  takenAt: true,
  sourceChecksum: true,
  sourceThumbhash: true,
  hidden: true,
  albums: { select: { albumId: true } },
} as const satisfies Prisma.PhotoSelect;

/** A photo the sync holds. */
export type KnownPhoto = Prisma.PhotoGetPayload<{ select: typeof KNOWN }>;

/**
 * The minutes since Immich last changed anything about a photo.
 *
 * @param asset - The photo, as Immich listed it.
 * @param now - The sync's time.
 * @returns The minutes, never below zero: a time ahead of Lantern's counts as that long ago, so a server whose clock is
 *   wrong neither keeps a clip waiting nor keeps the sync coming back.
 */
function minutesSinceChange(asset: ImmichAsset, now: Temporal.Instant): number {
  return Math.abs(now.epochMilliseconds - asset.updatedAt.epochMilliseconds) / 60_000;
}

/**
 * Whether Immich can show a photo Lantern doesn't show yet: it has made the preview and thumbnail and, for a clip, has
 * had time to encode it.
 *
 * @param asset - The photo, as Immich listed it.
 * @param now - The sync's time.
 * @returns True when it can.
 */
export function canShow(asset: ImmichAsset, now: Temporal.Instant): boolean {
  if (asset.thumbhash === null) return false;
  return asset.kind === "image" || minutesSinceChange(asset, now) >= CLIP_MINUTES;
}

/**
 * Whether a photo that waits for Immich should bring the next sync forward: one Immich changed lately, whose pictures
 * are probably on their way. A file Immich can't read never gets them, and waits for the usual syncs.
 *
 * @param asset - The photo, as Immich listed it.
 * @param now - The sync's time.
 * @returns True for a recent one.
 */
export function comesSoon(asset: ImmichAsset, now: Temporal.Instant): boolean {
  return minutesSinceChange(asset, now) < SOON_MINUTES;
}

/**
 * Whether a photo's file was replaced in Immich since it was last listed.
 *
 * @param photo - The photo's row.
 * @param asset - The photo, as Immich lists it now.
 * @returns True for another checksum; false when none was ever kept.
 */
export function isReplaced(photo: KnownPhoto, asset: ImmichAsset): boolean {
  return photo.sourceChecksum !== null && photo.sourceChecksum !== asset.checksum;
}

/**
 * Whether the preview Immich answers with is the replaced file's. Immich changes the checksum at once and goes on
 * sending the old preview, and giving the old hash, until its job has made the new one. Shown too early, the old picture
 * would be kept under the new address.
 *
 * @param photo - The photo's row, with the old preview's hash if a sync has read it.
 * @param asset - The photo, as Immich lists it now.
 * @param now - The sync's time.
 * @returns True once the hash has changed, or a day after Immich's last change when it hasn't.
 */
export function hasNewPreview(
  photo: KnownPhoto,
  asset: ImmichAsset,
  now: Temporal.Instant,
): boolean {
  if (!canShow(asset, now)) return false;
  const changed = photo.sourceThumbhash !== null && photo.sourceThumbhash !== asset.thumbhash;
  return changed || minutesSinceChange(asset, now) >= PREVIEW_MINUTES;
}

/**
 * A photo's caption: its description in Immich, cut by code point. A cut through an emoji's surrogate pair would be
 * stored with a replacement character, never match again, and rewrite the photo with a notice at every sync (#1359).
 *
 * @param asset - The photo, as Immich listed it.
 * @returns The caption, or null for none.
 */
function captionOf(asset: ImmichAsset): string | null {
  return asset.caption === null ? null : Array.from(asset.caption).slice(0, MAX_CAPTION).join("");
}

/**
 * What a row takes from Immich's listing.
 *
 * @param asset - The photo, as Immich listed it.
 * @returns The columns.
 */
function detailsOf(asset: ImmichAsset) {
  return {
    kind: asset.kind,
    durationMs: asset.durationMs,
    width: asset.width,
    height: asset.height,
    caption: captionOf(asset),
    takenAt: fromInstant(asset.takenAt),
    sourceChecksum: asset.checksum,
    sourceThumbhash: asset.thumbhash,
  };
}

/**
 * A row for a photo Immich has, ready to show. Its place in the library is when it was taken, as Immich says.
 *
 * @param asset - The photo, as Immich listed it.
 * @returns The row, with an id of its own.
 */
export function newPhoto(asset: ImmichAsset) {
  const id = uuidv7();
  const details = detailsOf(asset);
  return {
    id,
    source: "immich",
    storage: "immich",
    sourceRef: asset.id,
    // The address's form, as for any photo. What Immich sends is typed by its own bytes.
    displayKey: mediaKey(id, "display", "webp"),
    thumbKey: mediaKey(id, "thumb", "webp"),
    sortedAt: details.takenAt,
    ...details,
  } satisfies Prisma.PhotoCreateManyInput;
}

/**
 * A known photo's row as the listing leaves it, ready to show. One with no files here, because it came back or
 * never arrived, is Immich's to show from now on. One stored here keeps its stored picture's size until it's handed over
 * (convert.ts), and after that `bytes` and `displaySize`, which are its files'.
 *
 * @param photo - The photo's row.
 * @param asset - The photo, as Immich listed it.
 * @param options - What else the sync knows.
 * @param options.back - Whether it's in a chosen album again, its files gone since it left.
 * @param options.oldPreview - Whether its file was replaced and Immich still has the old preview. Then what the
 *   row says of the old file stays, so the next sync sees the change again.
 * @returns The row.
 */
export function followed(
  photo: KnownPhoto,
  asset: ImmichAsset,
  options: { readonly back: boolean; readonly oldPreview: boolean },
): KnownPhoto {
  const { caption, takenAt, ...file } = detailsOf(asset);
  const words = { ...photo, caption, takenAt };
  const mayHaveFiles = photo.status === "ready" && !options.back;
  if (photo.storage === "local" && mayHaveFiles) {
    if (options.oldPreview) return words;
    const { durationMs, sourceChecksum, sourceThumbhash } = file;
    return { ...words, durationMs, sourceChecksum, sourceThumbhash };
  }
  return {
    ...words,
    ...(options.oldPreview ? {} : file),
    storage: "immich",
    status: "ready",
    error: null,
    ...(mayHaveFiles ? {} : { bytes: null, displaySize: null }),
  };
}

/** The columns a screen shows, whose change is worth a notice. */
const SEEN = ["status", "kind", "durationMs", "width", "height", "caption", "takenAt"] as const;

/**
 * What changed between a photo's row and the one the listing leaves.
 *
 * @param photo - The row.
 * @param next - The row as the listing leaves it.
 * @returns `seen` for a change a screen shows, `kept` for one only the sync reads, or null for none.
 */
export function changeIn(photo: KnownPhoto, next: KnownPhoto): "seen" | "kept" | null {
  const differs = (key: keyof KnownPhoto) => {
    const [before, after] = [photo[key], next[key]];
    return before instanceof Date && after instanceof Date
      ? before.getTime() !== after.getTime()
      : before !== after;
  };
  if (SEEN.some(differs)) return "seen";
  return (Object.keys(next) as (keyof KnownPhoto)[]).some(differs) ? "kept" : null;
}
