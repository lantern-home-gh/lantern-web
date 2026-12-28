// fixed-layer.tsx: where a screen's fixed controls render, such as the floating add button: in the app's shell, outside
// the part of the screen a pull to refresh moves, so they stay put while the content moves under them.
"use client";

import { createContext, use, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * The shell's layer for fixed controls, once it has mounted; null outside the app's shell (a display, the gallery), where
 * they render in place.
 */
export const FixedLayerContext = createContext<HTMLElement | null>(null);

/**
 * Renders a fixed control in the shell's fixed layer, or in place where there is none.
 *
 * NOTE: a `fixed` element is placed by the viewport only while no ancestor has a transform or a translate. The app's
 * screen wrapper takes a translate while a pull to refresh holds the content down (`PULL_SHIFT_CLASS`), which would make
 * it their containing block and move them with the content (#1789), so they render outside it.
 *
 * @param props - The control.
 * @param props.children - The fixed control.
 * @returns The control, portalled into the layer or in place.
 */
export function FixedLayer({ children }: { readonly children: ReactNode }) {
  const layer = use(FixedLayerContext);
  return layer === null ? children : createPortal(children, layer);
}
