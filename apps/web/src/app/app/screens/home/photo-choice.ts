// photo-choice.ts: which photos Home's photos card plays: Recently added's, or the library's newest while nothing was
// added lately.

import type { Photo } from "@app/shared";

/**
 * The photos a card can show: processed, with a display rendition, and not hidden. The library leaves hidden photos
 * out (#1209), but a cache saved before that can still hold an adult's.
 *
 * @param photos - A page of the library or of an album.
 * @returns The ones it can show, in the page's order.
 */
export function showablePhotos(photos: readonly Photo[]): Photo[] {
  return photos.filter(
    (photo) => photo.status === "ready" && !photo.hidden && photo.displayUrl !== null,
  );
}

/**
 * The photos the card shuffles through (#760). Recently added's come by when they were added (`order=added`), and the
 * server cuts the page in that order, so with more than a page added lately the card still has the latest, even one
 * taken long ago.
 * While Recently added has none to show, the library's newest stand in, in the library's order, so a household whose
 * album hasn't changed in a month still sees its photos.
 *
 * @param recent - Recently added's newest page by when added; none while it loads.
 * @param library - The library's newest page, read only while Recently added has none to show; none until then.
 * @returns The photos, in the page's order; none while there are none to show.
 */
export function cardPhotos(
  recent: readonly Photo[] | undefined,
  library: readonly Photo[] | undefined,
): Photo[] {
  const added = showablePhotos(recent ?? []);
  return added.length > 0 ? added : showablePhotos(library ?? []);
}
