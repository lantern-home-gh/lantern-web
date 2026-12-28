// celebration.tsx: Lantern's own celebration effects: confetti, stars, and fireworks over a column or a screen, drawn
// with CSS in the member colours, cut to a brief glow under reduced motion, and gone after the celebration's 1.5 s.
"use client";

import type { MemberColor } from "@app/shared";
import { useEffect, type CSSProperties } from "react";

/** The effects, in the order a screen takes them in turn. */
export const CELEBRATIONS = ["confetti", "stars", "fireworks"] as const;

export type CelebrationKind = (typeof CELEBRATIONS)[number];

/** How long one plays: the design tokens' `celebration` motion. */
export const CELEBRATION_MS = 1500;

/** How many particles each effect throws. */
const COUNT: Readonly<Record<CelebrationKind, number>> = { confetti: 28, stars: 12, fireworks: 30 };

/** The member colours the particles take, in turn. */
const COLORS: readonly MemberColor[] = ["coral", "sky", "lime", "orchid", "sunflower", "teal"];

/**
 * Where a particle goes: a fixed spread rather than a random one, so an effect looks the same every time.
 *
 * @param kind - The effect.
 * @param index - The particle.
 * @returns Its custom properties: the way it flies, its delay, and its colour.
 */
function particle(kind: CelebrationKind, index: number): CSSProperties {
  const count = COUNT[kind];
  const color = COLORS[index % COLORS.length] ?? "coral";
  const angle = (index / count) * 2 * Math.PI;
  const step = (index * 37) % 100;
  const fly: Record<string, string> =
    kind === "confetti"
      ? { "--x": `${String((step - 50) * 3)}px`, "--y": `${String(220 + ((index * 53) % 160))}px` }
      : kind === "stars"
        ? {
            "--x": `${(Math.cos(angle) * 140).toFixed(0)}px`,
            "--y": `${(Math.sin(angle) * 140).toFixed(0)}px`,
          }
        : {
            // Three bursts, each a ring of ten, from three points across the top half.
            "--left": `${String(25 + 25 * Math.floor(index / 10))}%`,
            "--x": `${(Math.cos(angle * 3) * 90).toFixed(0)}px`,
            "--y": `${(Math.sin(angle * 3) * 90).toFixed(0)}px`,
          };
  return {
    ...fly,
    "--spin": `${String((index * 97) % 720)}deg`,
    "--delay": `${String(kind === "fireworks" ? Math.floor(index / 10) * 180 : (index % 7) * 40)}ms`,
    "--hue": `var(--member-${color}-accent)`,
  } as CSSProperties;
}

/**
 * A celebration over its container, which must be `relative`. Decorative: hidden from assistive technology, so the
 * caller says what happened in words. Calls `onDone` once it has played.
 *
 * @param props - What to play.
 * @param props.kind - The effect.
 * @param props.onDone - Called after 1.5 s, to take it away.
 */
export function Celebration({
  kind,
  onDone,
}: {
  readonly kind: CelebrationKind;
  readonly onDone?: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(() => onDone?.(), CELEBRATION_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [onDone]);
  return (
    <div
      aria-hidden
      data-celebration={kind}
      className="celebration pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-card"
    >
      {Array.from({ length: COUNT[kind] }, (_, index) => (
        <span key={index} className={`celebration-${kind}`} style={particle(kind, index)}>
          {kind === "stars" ? "★" : null}
        </span>
      ))}
    </div>
  );
}
