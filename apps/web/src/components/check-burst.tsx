// check-burst.tsx: the stars that fly out of a check as a to-do or a chore is done (#693), in the check's colour.

import type { CSSProperties } from "react";

/** The stars' directions, in degrees: eight, evenly round, none straight up, so two never cross the row's text. */
const ANGLES = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5] as const;

/**
 * The burst: a ring of stars from the check's centre, each flying out along its own angle and fading (`check-burst` in
 * globals.css). It plays once as it mounts, so key it by the press to play it again, with a key no sibling shares.
 * Decorative, so hidden from screen readers; its parent must be positioned. Reduced motion ends it at once, unseen.
 *
 * @param props - The colour and reach.
 * @param props.hue - The stars' colour, a CSS colour.
 * @param props.reach - How far they fly from the centre, in rem, so a display's larger type flies them further.
 */
export function CheckBurst({ hue, reach }: { readonly hue: string; readonly reach: number }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {ANGLES.map((degrees) => {
        const radians = (degrees * Math.PI) / 180;
        const style = {
          "--x": `${(Math.cos(radians) * reach).toFixed(2)}rem`,
          "--y": `${(Math.sin(radians) * reach).toFixed(2)}rem`,
          "--hue": hue,
        } as CSSProperties;
        return (
          <span key={degrees} className="check-burst" style={style}>
            ★
          </span>
        );
      })}
    </span>
  );
}
