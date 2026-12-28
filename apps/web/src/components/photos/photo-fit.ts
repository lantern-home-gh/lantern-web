// photo-fit.ts: whether a slideshow fills its frame with a photo, cropping it, or shows the photo whole, from the two
// shapes.

/** A width and a height, in any one unit. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Fill the frame, cropping what overflows, or show the whole photo inside it. */
export type PhotoFit = "cover" | "contain";

/**
 * The least share of a photo that filling the frame may keep. A 4:3 or 3:2 photo on a 16:9 screen keeps 75% or more
 * and fills it; a photo framed the other way from the screen keeps under half, and shows whole.
 */
export const COVER_KEEPS = 0.7;

/**
 * How a photo goes into a frame (PHO-3, #809): filling it while that keeps most of the photo, and whole otherwise.
 *
 * @param photo - The photo's size, as loaded.
 * @param frame - The frame's size on screen.
 * @returns `cover` to fill the frame, or `contain` to show the photo whole; `cover` when either size is empty, as the
 *   slideshow has always done.
 */
export function photoFit(photo: Size, frame: Size): PhotoFit {
  const empty = photo.width <= 0 || photo.height <= 0 || frame.width <= 0 || frame.height <= 0;
  if (empty) return "cover";
  const photoShape = photo.width / photo.height;
  const frameShape = frame.width / frame.height;
  // Filling the frame crops the photo along one side only, so the share it keeps is the narrower shape over the wider.
  const kept = Math.min(photoShape, frameShape) / Math.max(photoShape, frameShape);
  return kept >= COVER_KEEPS ? "cover" : "contain";
}
