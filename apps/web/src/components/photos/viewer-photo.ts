// viewer-photo.ts: which photo the photo viewer shows, kept by id so a refetch that adds or drops photos around it
// doesn't move it to another one, and the photos beside it, which a display fetches ahead.

/** Anything the viewer can show, as far as finding one goes. */
interface Identified {
  readonly id: string;
}

/**
 * Where the open photo is in the list as it is now. The viewer keeps the photo's id rather than its place, since a
 * refetch after a sync adds photos above it, and another adult hiding one shifts the rest: its place is worked out
 * again on every render.
 *
 * @param photos - The photos the viewer pages through, in order.
 * @param id - The open photo's id; null while the viewer is closed.
 * @returns Its index, or null while the viewer is closed or once the photo has left the list.
 */
export function viewerIndex(photos: readonly Identified[], id: string | null): number | null {
  if (id === null) return null;
  const index = photos.findIndex((photo) => photo.id === id);
  return index < 0 ? null : index;
}

/**
 * The photo before or after the open one, for the viewer's previous and next.
 *
 * @param photos - The photos the viewer pages through, in order.
 * @param id - The open photo's id; null while the viewer is closed.
 * @param step - -1 for the previous photo, 1 for the next.
 * @returns That photo's id, or null at either end, while closed, or once the open photo has left the list.
 */
export function steppedPhotoId(
  photos: readonly Identified[],
  id: string | null,
  step: -1 | 1,
): string | null {
  const index = viewerIndex(photos, id);
  if (index === null) return null;
  return photos[index + step]?.id ?? null;
}

/**
 * What a display has ready while the viewer is open: the photos on either side of the one on screen, the next first,
 * since people mostly page that way. Only a clip's poster is among them. The clip itself may be 100 MB, and while it
 * came the photos after it would wait.
 *
 * @param photos - The photos the viewer pages through, in order.
 * @param id - The open photo's id; null while the viewer is closed.
 * @returns Their addresses, one at either end of the list, and none while closed or once the open photo has left it.
 */
export function besideOpen(
  photos: readonly (Identified & { readonly displayUrl: string })[],
  id: string | null,
): string[] {
  const index = viewerIndex(photos, id);
  if (index === null) return [];
  return [photos[index + 1], photos[index - 1]].flatMap((photo) => photo?.displayUrl ?? []);
}
