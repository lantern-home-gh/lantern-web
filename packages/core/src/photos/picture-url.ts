// picture-url.ts: the address of a picture a member, a routine's step, or a reward shows: one select and one rule, so
// none of them hands out the address of a picture that can't be shown.

import { mediaUrl } from "@app/shared";
import type { Photo } from "../generated/prisma/client";

/** What a query reads of a picture to give its address. */
export const PICTURE = { thumbKey: true, status: true } as const satisfies Partial<
  Record<keyof Photo, true>
>;

/** A picture as {@link PICTURE} reads it. */
export type PictureRow = Pick<Photo, keyof typeof PICTURE>;

/**
 * A picture's thumbnail's address. None while the picture isn't ready, such as one whose photo Immich no longer has:
 * with an address, screens would show a broken picture instead of the buddy, emoji, or initial.
 *
 * @param picture - The picture, read with {@link PICTURE}; null for none chosen.
 * @returns The address, or null.
 */
export function pictureUrl(picture: PictureRow | null): string | null {
  return picture?.status === "ready" ? mediaUrl(picture.thumbKey) : null;
}
