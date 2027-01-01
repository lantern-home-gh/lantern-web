// dashboard-slideshow.tsx: the slideshow Home's photos card plays: each photo whole in a frame to the card's edges,
// square or the card's box, crossfading every few seconds, with the caption of the one on screen over its foot.

import type { Photo } from "@app/shared";
import { Crossfade } from "@/components/crossfade";
import type { PhotoFit } from "./photo-fit";
import { PhotoSlideshow } from "./photo-slideshow";

/** How long each photo shows on the card before the next fades in. */
export const CARD_SLIDE_MS = 8_000;

/** How long the card's crossfade takes. */
const CARD_FADE_MS = 1_000;

/** Every photo shows whole, over a blurred copy of itself where its shape isn't the frame's. */
const whole = (): PhotoFit => "contain";

/**
 * The card's slideshow (DASH-1, #713): the photos shuffled, a new order each time the card mounts and each pass, as the
 * screensaver's (#760), and the caption of the photo on screen on a soft gradient at the foot, crossfading with its
 * photo (#1643). Named for screen readers as a whole, since its photos change by themselves.
 *
 * The frame is square, whatever the photos' shapes, and never taller than 70% of the screen, so the card's height holds
 * still (#1196); on Home's grid it fills the box the layout gives the card instead (`.home-fill` in globals.css,
 * #1799), which holds still as well. Every photo shows whole in it, over a blurred copy of itself, with nothing cut and
 * nothing zoomed.
 *
 * @param props - The photos and the frame's name.
 * @param props.photos - The photos, at least one, in any order.
 * @param props.label - The frame's accessible name ("Recent photos").
 * @param props.keepAhead - On a display, fetches the next photos into its own storage ahead of time (DSP-8).
 */
export function DashboardSlideshow({
  photos,
  label,
  keepAhead = false,
}: {
  readonly photos: readonly Photo[];
  readonly label: string;
  readonly keepAhead?: boolean;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      // Pulsing as a skeleton until its first photo has loaded (`slideshow-waiting` in globals.css, #1956).
      className="slideshow-waiting home-fill relative aspect-square max-h-[70dvh] w-full overflow-hidden bg-surface-muted"
    >
      <PhotoSlideshow
        photos={photos}
        order="shuffle"
        slideMs={CARD_SLIDE_MS}
        fadeMs={CARD_FADE_MS}
        panZoom={false}
        fitOf={whole}
        keepAs={keepAhead ? "home" : undefined}
      >
        {(current) => (
          // The gradient goes with its caption, so a photo without one shows whole.
          <Crossfade
            id={current?.caption ?? ""}
            ms={CARD_FADE_MS}
            className="absolute inset-x-0 bottom-0 z-30 items-end"
          >
            {current?.caption != null && (
              <p className="line-clamp-2 bg-linear-to-t from-black/60 to-transparent px-3 pt-8 pb-2 text-body font-semibold text-white">
                {current.caption}
              </p>
            )}
          </Crossfade>
        )}
      </PhotoSlideshow>
    </div>
  );
}
