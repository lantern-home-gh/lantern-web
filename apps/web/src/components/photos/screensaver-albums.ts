// screensaver-albums.ts: a display's chosen screensaver albums as its settings form shows and changes them, leaving
// out albums no longer listed, such as an Immich album an admin has since unlinked.

/** The most albums a display may choose, as its settings allow. */
export const MAX_ALBUMS = 20;

/** An album the form offers, as far as choosing one goes. */
interface Listed {
  readonly id: string;
}

/**
 * The chosen albums still listed, in the order they were chosen. A display's settings keep an album's id after the
 * album is unlinked, so the form would show nothing chosen while the screensaver still asks for the stale one; leaving
 * stale ids out shows the choice as it can be made, and the next change saves it without them.
 *
 * @param albumIds - The display's stored choice; none for the whole library.
 * @param albums - The albums offered. None means they haven't loaded yet, since Recently added is always listed, so the
 *   stored choice is kept as it is until they have.
 * @returns The chosen ids that name a listed album.
 */
export function listedAlbumIds(
  albumIds: readonly string[],
  albums: readonly Listed[],
): readonly string[] {
  if (albums.length === 0) return albumIds;
  const listed = new Set(albums.map((album) => album.id));
  return albumIds.filter((id) => listed.has(id));
}

/**
 * The choice after an album's chip is pressed: stale ids dropped, so they no longer count toward {@link MAX_ALBUMS},
 * then the album added (up to the limit) or taken off.
 *
 * @param albumIds - The display's stored choice.
 * @param albums - The albums offered.
 * @param id - The album pressed.
 * @param chosen - Whether it's now chosen.
 * @returns The new choice.
 */
export function toggledAlbumIds(
  albumIds: readonly string[],
  albums: readonly Listed[],
  id: string,
  chosen: boolean,
): string[] {
  const listed = listedAlbumIds(albumIds, albums).filter((other) => other !== id);
  return chosen ? [...listed, id].slice(0, MAX_ALBUMS) : listed;
}
