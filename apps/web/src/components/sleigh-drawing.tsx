// sleigh-drawing.tsx: winter's fly-by: Lantern's own drawing of a sleigh with its driver and a sack, pulled by three
// reindeer, as inline SVG in the design tokens' colours.

/**
 * One reindeer, galloping to the right, in the ink's muted colour so the team reads as a silhouette against the sky.
 * Plain, with no red nose: the drawing is Lantern's own, after no character.
 *
 * @param props - Where it runs.
 * @param props.x - How far along the team it runs, in the drawing's units.
 * @returns The reindeer.
 */
function Reindeer({ x }: { readonly x: number }) {
  return (
    <g transform={`translate(${String(x)} 0)`}>
      <ellipse cx="20" cy="52" rx="16" ry="7" />
      <path d="M32 49 L40 38" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="43" cy="36" rx="6" ry="3.5" />
      <path
        d="M40 33 L36 25 M38 29 L34 28 M41 33 L43 24 M42 28 L46 26"
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M30 56 L40 62 M27 57 L36 65 M10 56 L2 62 M13 57 L6 66"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path d="M4 49 L0 46" fill="none" strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

/**
 * The sleigh at the left, its driver in a coral coat, hat, and white beard, the sack behind, the reins, and three
 * reindeer leading to the right, the way it flies. Colours come from the tokens (the coat and the sleigh in coral, the
 * trim and the beard in the surface, the sack in tangerine), so it takes each theme as the screens do. Decorative:
 * the fly-by around it is hidden from assistive technology.
 *
 * @returns The SVG, as wide as its container.
 */
export function SleighDrawing() {
  return (
    <svg viewBox="0 0 320 90" className="h-auto w-full overflow-visible" focusable="false">
      <g fill="var(--text-muted)" stroke="var(--text-muted)">
        <Reindeer x={140} />
        <Reindeer x={196} />
        <Reindeer x={252} />
      </g>
      {/* The reins, from the driver's hand along the team to the lead reindeer. */}
      <path
        d="M84 38 Q150 30 170 46 T226 46 T290 40"
        fill="none"
        stroke="var(--text-muted)"
        strokeWidth="1.2"
      />
      {/* The runner and its struts. */}
      <path
        d="M8 80 H100 Q116 80 113 66"
        fill="none"
        stroke="var(--text)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path d="M34 72 V80 M84 72 V80" stroke="var(--text)" strokeWidth="2.5" />
      {/* The sack, then the driver: coat, arm, face, beard, and hat with its trim and bobble. */}
      <ellipse cx="30" cy="40" rx="14" ry="13" fill="var(--member-tangerine-accent)" />
      <ellipse cx="62" cy="44" rx="13" ry="14" fill="var(--member-coral-accent)" />
      <path
        d="M70 42 L84 37"
        stroke="var(--member-coral-accent)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="64" cy="26" r="7" fill="var(--member-rose-fill)" />
      <path
        d="M57 27 Q58 38 64 39 Q70 38 71 27 Q64 31 57 27 Z"
        fill="var(--surface)"
        stroke="var(--text-muted)"
        strokeWidth="0.75"
      />
      <path d="M56 21 L72 21 L52 9 Z" fill="var(--member-coral-accent)" />
      <rect x="55" y="19" width="18" height="4" rx="2" fill="var(--surface)" />
      <circle cx="52" cy="9" r="3" fill="var(--surface)" />
      {/* The sleigh's body in front of the driver, with its trim. */}
      <path
        d="M16 48 H88 Q100 48 102 62 L98 72 H30 Q14 72 16 48 Z"
        fill="var(--member-coral-accent)"
      />
      <path d="M22 54 H94" stroke="var(--surface)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
