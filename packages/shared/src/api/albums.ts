// albums.ts: photo albums on the wire: the Immich albums an admin chose, with Recently added first.

import * as z from "zod";

/** The longest album name: an Immich album's is cut to it when chosen. */
export const MAX_ALBUM_NAME = 80;

/** Recently added's id: an album worked out when read, never stored (docs/decisions/592-albums.md). */
export const RECENTLY_ADDED = "recent";

/** How far back Recently added reaches, in days. */
export const RECENTLY_ADDED_DAYS = 30;

/** An album's id where Recently added may stand for one: the library's filter, and a display's screensaver albums. */
export const albumRefSchema = z.union([z.uuid(), z.literal(RECENTLY_ADDED)]);

/** An album, as the chips show it. */
export const albumSchema = z.object({
  id: albumRefSchema,
  /** Empty for Recently added, which screens name in their own words. */
  name: z.string(),
  kind: z.enum(["recent", "album"]),
  /** Its photos everyone may see: processed and not hidden. */
  count: z.number().int(),
  /** Its newest photo's thumbnail; null while it has none. */
  coverUrl: z.string().nullable(),
  /**
   * An Immich album, which an admin may share with a linked household (LNK-2); not Recently added, From family, or a
   * linked household's album. Absent from albums cached before it was added.
   */
  shareable: z.boolean().optional(),
});

export type Album = z.infer<typeof albumSchema>;

export type AlbumRef = z.infer<typeof albumRefSchema>;
