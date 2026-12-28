// scope.ts: which photos the library and its albums hold: the library's sources, and an album's photos (Recently
// added's worked out from when they were added).

import { RECENTLY_ADDED, RECENTLY_ADDED_DAYS, nowInstant } from "@app/shared";
import { fromInstant } from "../db/dates";
import type { Prisma } from "../generated/prisma/client";

/**
 * The sources whose photos make up the library: Immich (PHO-1), approved uploads kept in Lantern (PHO-8), and a linked
 * household's shared albums (LNK-2); a recipe's photo never does.
 */
export const LIBRARY_SOURCES = ["immich", "upload", "linked"] as const;

/**
 * Which photos an album holds: its links, or, for Recently added, the library's photos added in its days.
 *
 * @param id - An album's id, or Recently added's.
 * @returns The filter.
 */
export function albumPhotosWhere(id: string): Prisma.PhotoWhereInput {
  if (id === RECENTLY_ADDED) {
    return {
      createdAt: { gte: fromInstant(nowInstant().subtract({ hours: RECENTLY_ADDED_DAYS * 24 })) },
    };
  }
  return { albums: { some: { albumId: id } } };
}
