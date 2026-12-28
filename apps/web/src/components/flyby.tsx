// flyby.tsx: a holiday's easter egg: its drawing flying once across the top of the screen, and the hooks that send it
// (three taps, the holiday's word typed, and the holiday's own times).
"use client";

import type { Holiday, Temporal } from "@app/shared";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FixedLayer } from "@/components/fixed-layer";
import { SleighDrawing } from "@/components/sleigh-drawing";
import { FLYBYS, flybyDue, stepTaps, stepTyped } from "@/lib/flyby";
import { takesTyping } from "@/lib/pinned-page";
import { cn } from "@/lib/utils";

/** How long one flight takes, from off the left edge to off the right: `flyby-cross` in `globals.css`. */
export const FLYBY_MS = 7_000;

/** Each holiday's drawing. A holiday added to `HOLIDAY_MODES` needs one here before it builds. */
const DRAWINGS: Readonly<Record<Holiday, () => ReactNode>> = {
  winter: () => <SleighDrawing />,
};

/**
 * One flight of the holiday's drawing over the screen, or over its container when `contained` (the gallery's sample,
 * which must be `relative`). Decorative: hidden from assistive technology and taking no pointer events. Calls `onDone`
 * once it's gone. The caller shows it only while `useHolidayMode` names a holiday, so never under reduced motion, and
 * never under night mode or the screensaver (`useFlyby`'s `enabled`).
 *
 * Over the screen it renders through {@link FixedLayer}, so in the app a pull to refresh doesn't carry it down. Its
 * keyframes are `flyby-cross` and `flyby-bob` in `globals.css`.
 *
 * @param props - Which drawing, when it's gone, and where it flies.
 * @param props.holiday - The holiday whose drawing flies.
 * @param props.onDone - Called after {@link FLYBY_MS}, to take it away.
 * @param props.contained - Flies within the container instead of over the screen.
 * @returns The flight.
 */
export function Flyby({
  holiday,
  onDone,
  contained = false,
}: {
  readonly holiday: Holiday;
  readonly onDone: () => void;
  readonly contained?: boolean;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, FLYBY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [onDone]);
  const flight = (
    <div
      aria-hidden
      data-flyby
      // z-40, as the holiday's effect: under dialogs and the screensaver (z-50), the keyboard, and night mode.
      className={cn(
        "flyby-sky pointer-events-none inset-0 overflow-hidden",
        contained ? "absolute" : "fixed z-40",
      )}
    >
      <div className="flyby">
        <div className="flyby-bob">{DRAWINGS[holiday]()}</div>
      </div>
    </div>
  );
  return contained ? flight : <FixedLayer>{flight}</FixedLayer>;
}

/** What {@link useFlyby} gives a screen. */
export interface FlybyControl {
  /** Whether the drawing is flying now. */
  readonly flying: boolean;
  /** Sends it, while enabled; nothing while it's already flying. */
  readonly send: () => void;
  /** Counts one tap, by the event's `timeStamp`; the third within 2 seconds sends it. */
  readonly tap: (at: number) => void;
  /** The flight's `onDone`. */
  readonly done: () => void;
}

/**
 * Whether the holiday's drawing is flying, with what sends it and what takes it away. A send while it's already flying
 * does nothing, so taps and the clock never stack two. When it stops being enabled (holiday mode off, night mode, the
 * screensaver), a flight under way ends rather than waiting to fly once enabled again. With `now`, as a display passes
 * it, it also flies by itself at the holiday's own times (`flybyDue`), once each.
 *
 * @param holiday - The holiday chosen, or null for none.
 * @param enabled - Whether it may fly now.
 * @param now - Now on the household's clock, on a display; leave it out where it never flies by itself.
 * @returns The control.
 */
export function useFlyby(
  holiday: Holiday | null,
  enabled: boolean,
  now?: Temporal.ZonedDateTime,
): FlybyControl {
  const active = holiday !== null && enabled;
  const [flying, setFlying] = useState(false);
  // Ended while rendering, so the frame it's disabled in already has it gone.
  if (flying && !active) setFlying(false);
  const send = useCallback(() => {
    if (active) setFlying(true);
  }, [active]);
  const tapsRef = useRef<readonly number[]>([]);
  const tap = useCallback(
    (at: number) => {
      const step = stepTaps(tapsRef.current, at);
      tapsRef.current = step.taps;
      if (step.fire) send();
    },
    [send],
  );
  // Sent while rendering, keyed by the hour rather than the minute, so a render or a tab coming back within that minute
  // sends it once. An hour that comes while it may not fly (under night mode, say) is passed by, not kept for later.
  const due = holiday !== null && now !== undefined ? flybyDue(holiday, now) : null;
  const [sentDue, setSentDue] = useState<string | null>(null);
  if (due !== null && due !== sentDue) {
    setSentDue(due);
    if (active) setFlying(true);
  }
  const done = useCallback(() => {
    setFlying(false);
  }, []);
  return { flying, send, tap, done };
}

/**
 * Counts taps on an element for the fly-by: a pointer listener added to the element itself, so it stays what it is (a
 * clock, a heading) with no extra control or tab stop for something nobody needs. Side effect: a `pointerup` listener
 * on the element while mounted and `onTap` is given.
 *
 * @param ref - The element tapped.
 * @param onTap - {@link FlybyControl.tap}, or undefined for none.
 */
export function useTapsOn(
  ref: RefObject<HTMLElement | null>,
  onTap: ((at: number) => void) | undefined,
): void {
  useEffect(() => {
    const element = ref.current;
    if (element === null || onTap === undefined) return undefined;
    const listener = (event: PointerEvent) => {
      onTap(event.timeStamp);
    };
    element.addEventListener("pointerup", listener);
    return () => {
      element.removeEventListener("pointerup", listener);
    };
  }, [ref, onTap]);
}

/**
 * Sends the fly-by when the holiday's word is typed, outside any field, so it never fires from something being written.
 * The keyboard's way to the easter egg the taps give a pointer. Side effect: a `keydown` listener on `window` while a
 * holiday is chosen.
 *
 * @param holiday - The holiday chosen, or null for none.
 * @param send - {@link FlybyControl.send}.
 */
export function useTypedFlyby(holiday: Holiday | null, send: () => void): void {
  useEffect(() => {
    if (holiday === null) return undefined;
    const { word } = FLYBYS[holiday];
    let typed = "";
    const listener = (event: KeyboardEvent) => {
      if (takesTyping(document.activeElement)) {
        typed = "";
        return;
      }
      const step = stepTyped(
        typed,
        event.key,
        event.ctrlKey || event.altKey || event.metaKey,
        word,
      );
      ({ typed } = step);
      if (step.fire) send();
    };
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
    };
  }, [holiday, send]);
}
