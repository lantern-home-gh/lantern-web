// buddy.tsx: Lantern's built-in buddy avatars: twelve original drawings, each a few simple shapes in the member's own
// colours, for an avatar without a photo.

// Drawn for Lantern, no licensed characters (THM-3). Every buddy fills its face with the member's colour fill and
// draws its features in the avatar's glyph colour (currentColor), so it reads on the member's accent in either theme.

import type { Buddy as BuddyId, MemberColor } from "@app/shared";
import type { ReactNode } from "react";

/** Each buddy's shapes on a 32 × 32 grid, given the face colour; features take the glyph colour (currentColor). */
const DRAWINGS: Readonly<Record<BuddyId, (face: string) => ReactNode>> = {
  fox: (face) => (
    <>
      <path d="M6 6 L12 13 L20 13 L26 6 L25 18 Q16 30 7 18 Z" fill={face} />
      <circle cx="12.5" cy="18" r="1.5" fill="currentColor" />
      <circle cx="19.5" cy="18" r="1.5" fill="currentColor" />
      <circle cx="16" cy="23" r="1.5" fill="currentColor" />
    </>
  ),
  cat: (face) => (
    <>
      <path d="M8 7 L12 12 L20 12 L24 7 L25 18 A9 9 0 0 1 7 18 Z" fill={face} />
      <circle cx="12.5" cy="17" r="1.5" fill="currentColor" />
      <circle cx="19.5" cy="17" r="1.5" fill="currentColor" />
      <path
        d="M15 21 L17 21 L16 22.5 Z M9 21 L4 20 M9 23 L4 24 M23 21 L28 20 M23 23 L28 24"
        stroke="currentColor"
        strokeWidth="1"
        fill="currentColor"
      />
    </>
  ),
  bear: (face) => (
    <>
      <circle cx="9" cy="9" r="4" fill={face} />
      <circle cx="23" cy="9" r="4" fill={face} />
      <circle cx="16" cy="17" r="10" fill={face} />
      <circle cx="12.5" cy="15" r="1.5" fill="currentColor" />
      <circle cx="19.5" cy="15" r="1.5" fill="currentColor" />
      <ellipse cx="16" cy="21" rx="2.5" ry="1.8" fill="currentColor" />
    </>
  ),
  bunny: (face) => (
    <>
      <ellipse cx="12" cy="7" rx="2.5" ry="6" fill={face} />
      <ellipse cx="20" cy="7" rx="2.5" ry="6" fill={face} />
      <circle cx="16" cy="19" r="9" fill={face} />
      <circle cx="12.5" cy="18" r="1.5" fill="currentColor" />
      <circle cx="19.5" cy="18" r="1.5" fill="currentColor" />
      <path d="M14.5 22 L17.5 22 L16 23.5 Z" fill="currentColor" />
    </>
  ),
  owl: (face) => (
    <>
      <path d="M7 8 L11 11 L21 11 L25 8 L25 20 A9 9 0 0 1 7 20 Z" fill={face} />
      <circle cx="12" cy="17" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="20" cy="17" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="17" r="1.2" fill="currentColor" />
      <circle cx="20" cy="17" r="1.2" fill="currentColor" />
      <path d="M14.5 21 L17.5 21 L16 24 Z" fill="currentColor" />
    </>
  ),
  panda: (face) => (
    <>
      <circle cx="9" cy="9" r="4" fill="currentColor" />
      <circle cx="23" cy="9" r="4" fill="currentColor" />
      <circle cx="16" cy="17" r="10" fill={face} />
      <ellipse cx="12" cy="16" rx="2.5" ry="3" fill="currentColor" />
      <ellipse cx="20" cy="16" rx="2.5" ry="3" fill="currentColor" />
      <ellipse cx="16" cy="21.5" rx="2" ry="1.4" fill="currentColor" />
    </>
  ),
  frog: (face) => (
    <>
      <circle cx="10" cy="11" r="4" fill={face} />
      <circle cx="22" cy="11" r="4" fill={face} />
      <ellipse cx="16" cy="19" rx="11" ry="8" fill={face} />
      <circle cx="10" cy="11" r="1.6" fill="currentColor" />
      <circle cx="22" cy="11" r="1.6" fill="currentColor" />
      <path
        d="M10 21 Q16 25 22 21"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </>
  ),
  penguin: (face) => (
    <>
      <ellipse cx="16" cy="17" rx="10" ry="11" fill="currentColor" />
      <ellipse cx="16" cy="19" rx="7" ry="8" fill={face} />
      <circle cx="13" cy="15" r="1.4" fill="currentColor" />
      <circle cx="19" cy="15" r="1.4" fill="currentColor" />
      <path d="M14 18 L18 18 L16 20.5 Z" fill="currentColor" />
    </>
  ),
  lion: (face) => (
    <>
      <circle cx="16" cy="16" r="13" fill="currentColor" opacity="0.35" />
      <circle cx="16" cy="17" r="9" fill={face} />
      <circle cx="12.5" cy="15.5" r="1.5" fill="currentColor" />
      <circle cx="19.5" cy="15.5" r="1.5" fill="currentColor" />
      <path
        d="M14.5 19.5 L17.5 19.5 L16 21 Z M16 21 L16 23"
        stroke="currentColor"
        strokeWidth="1"
        fill="currentColor"
      />
    </>
  ),
  mouse: (face) => (
    <>
      <circle cx="8" cy="11" r="6" fill={face} />
      <circle cx="24" cy="11" r="6" fill={face} />
      <ellipse cx="16" cy="19" rx="8" ry="8.5" fill={face} />
      <circle cx="13" cy="18" r="1.4" fill="currentColor" />
      <circle cx="19" cy="18" r="1.4" fill="currentColor" />
      <circle cx="16" cy="23" r="1.4" fill="currentColor" />
    </>
  ),
  robot: (face) => (
    <>
      <path d="M16 4 L16 8" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="16" cy="4" r="1.6" fill="currentColor" />
      <rect x="6" y="8" width="20" height="18" rx="4" fill={face} />
      <rect x="10" y="13" width="4" height="4" rx="1" fill="currentColor" />
      <rect x="18" y="13" width="4" height="4" rx="1" fill="currentColor" />
      <path d="M11 21.5 L21 21.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  dino: (face) => (
    <>
      <path d="M9 9 L12 5 L14 9 L17 4 L19 9 L22 6 L23 11 Z" fill="currentColor" />
      <path d="M6 15 Q6 8 15 8 Q26 8 26 16 L26 22 Q26 27 20 27 L12 27 Q6 27 6 21 Z" fill={face} />
      <circle cx="19" cy="15" r="1.6" fill="currentColor" />
      <path
        d="M11 22 Q16 25 22 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </>
  ),
};

/**
 * A buddy, filling its box: the avatar it sits in gives the size, the background (the member's accent), and the glyph
 * colour its features take. Decorative: the avatar names the member.
 *
 * @param props - Which buddy, and whose colour.
 * @param props.buddy - The buddy.
 * @param props.color - The member's colour, whose fill the face takes.
 * @param props.className - Sizing, such as `size-full`.
 */
export function Buddy({
  buddy,
  color,
  className,
}: {
  readonly buddy: BuddyId;
  readonly color: MemberColor;
  readonly className?: string;
}) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      {DRAWINGS[buddy](`var(--member-${color}-fill)`)}
    </svg>
  );
}
