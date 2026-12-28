// album-address.ts: the Photos screen's address with one album chosen or none, and whether the album an address asks
// for has gone.

import { ApiError } from "@app/shared";

/**
 * The Photos screen's address with `?album=` set to an album, or dropped for every photo; any other query stays.
 *
 * @param base - The screen's path on its surface, such as `/app/photos`.
 * @param search - The address's query now, with or without its `?`.
 * @param id - The album to show, or null for the whole library.
 * @returns The path and query.
 */
export function albumAddress(base: string, search: string, id: string | null): string {
  const query = new URLSearchParams(search);
  if (id === null) query.delete("album");
  else query.set("album", id);
  const text = query.toString();
  return text === "" ? base : `${base}?${text}`;
}

/**
 * Whether the album an address asks for isn't there: the library's read of it answered 404, as for an album unlinked
 * from Immich since the link was made, or a mistyped id. The screen then shows every photo and says so, rather than
 * calling the album empty (#1407).
 *
 * @param album - The address's album, or null for none.
 * @param error - The library read's error, if any.
 * @returns True when the album asked for has gone.
 */
export function isGoneAlbum(album: string | null, error: unknown): boolean {
  return album !== null && error instanceof ApiError && error.status === 404;
}
