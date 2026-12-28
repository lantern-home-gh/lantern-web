// night-overlay.tsx: night mode's cover: a dim or black layer over the whole display that a tap lifts.
"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/** How long night takes to fall: the cover fading in when night starts. */
const FADE_IN_MS = 1_500;

/**
 * How long the cover takes to lift when night ends by itself: slower than it falls, so a slideshow coming back beneath
 * has faded in before the cover has gone.
 */
const FADE_OUT_MS = 3_000;

export interface NightOverlayProps {
  readonly active: boolean;
  /** Dim keeps the calendar faintly visible; black turns the screen off as far as a browser can. */
  readonly style: "dim" | "black";
  /** The accessible name of the tap that wakes the display. */
  readonly label: string;
  readonly onWake: () => void;
}

/**
 * The overlay; nothing while inactive. It renders into an element of its own, added at the end of the body each time
 * night starts, as the keyboard dock does (keyboard.tsx): a modal dialog opened before then marked the rest of the page
 * inert and treats a press outside itself as dismissing it, but leaves alone an element added after it opened. So the
 * overlay covers open dialogs, sheets, and the keyboard (`z-[70]`, above their `z-50` and `z-[60]`), and the first tap
 * wakes the display without closing the dialog under it.
 *
 * A night that starts while the display runs fades in, and one that ends by itself fades out (#1643), so the slideshow
 * or the screen never turns dark or light in one frame. A tap lifts it at once, and a display that loads at night, as
 * a new build's reload does, is dark from its first frame rather than lighting the room.
 *
 * Side effects while shown: the host element in `<body>`, removed once night has ended; a timer while it lifts.
 *
 * @param props - Whether night is on, its style, the tap's name, and the wake.
 * @param props.active - Whether night mode covers the display.
 * @param props.style - Dim or black.
 * @param props.label - The tap's accessible name.
 * @param props.onWake - Called by the tap.
 * @returns The overlay in its host, or nothing.
 */
export function NightOverlay({ active, style, label, onWake }: NightOverlayProps) {
  // Followed while rendering, so the frame night ends in already has the cover lifting rather than gone.
  const [wasActive, setWasActive] = useState(active);
  // Night on as the display loads covers it from the first frame; a night that starts later falls.
  const [falls, setFalls] = useState(false);
  const [lifting, setLifting] = useState(false);
  const [woken, setWoken] = useState(false);
  if (wasActive !== active) {
    setWasActive(active);
    setFalls(active);
    setLifting(!active && !woken);
    setWoken(false);
  }
  useEffect(() => {
    if (!lifting) return undefined;
    const timer = setTimeout(() => {
      setLifting(false);
    }, FADE_OUT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [lifting]);
  const shown = active || lifting;
  // A new host each time night starts, so it is newer than any dialog open by then.
  const host = useMemo(
    () => (shown && typeof document !== "undefined" ? document.createElement("div") : null),
    [shown],
  );
  // Before paint, so the display never shows a frame uncovered.
  useLayoutEffect(() => {
    if (host === null) return undefined;
    document.body.append(host);
    return () => {
      host.remove();
    };
  }, [host]);
  if (host === null) return null;
  return createPortal(
    <button
      type="button"
      aria-label={label}
      data-testid="night-overlay"
      className={cn(
        "fixed inset-0 z-[70] cursor-default transition-opacity ease-in-out",
        style === "black" ? "bg-black" : "bg-black/80",
        active ? "opacity-100" : "opacity-0",
        falls && "starting:opacity-0",
      )}
      style={{ transitionDuration: `${String(active ? FADE_IN_MS : FADE_OUT_MS)}ms` }}
      // A click, not a pointer-down: with the overlay gone before the pointer lifts, the browser would send the
      // click to whatever is underneath. It lifts the cover at once, as night ends or while it already fades.
      onClick={() => {
        setWoken(true);
        setLifting(false);
        onWake();
      }}
    />,
    host,
  );
}
