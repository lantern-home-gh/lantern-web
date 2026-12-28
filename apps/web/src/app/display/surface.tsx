// surface.tsx: marks the document as the display (data-surface="display" on <html>), which scales the root font size
// and raises controls to 56 px touch targets (globals.css).
"use client";

import { useEffect } from "react";
import { DARK_START_SCRIPT } from "@/lib/reload-dark";

/**
 * Runs while the HTML is parsed, so the display's scale applies from the first frame rather than after hydration, and
 * a page reloaded during the screensaver starts dark (#1645).
 */
const SURFACE_SCRIPT = `document.documentElement.dataset.surface="display";${DARK_START_SCRIPT}`;

/**
 * Sets the display surface: an inline script for the first paint of a full page load, and an effect for arriving by
 * client navigation, which also removes the mark on leaving.
 *
 * @returns The inline script.
 */
export function DisplaySurface() {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.surface = "display";
    return () => {
      delete root.dataset.surface;
    };
  }, []);
  // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml -- a constant from this repository
  return <script dangerouslySetInnerHTML={{ __html: SURFACE_SCRIPT }} />;
}
