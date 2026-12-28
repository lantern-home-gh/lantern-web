// layout.tsx: the display route's viewport: no pinch zoom, since a wall display is an appliance; its manifest, so a
// display installs as its own full-screen app; the display surface's scale.

// Rendering per request, so it carries the household's locale, zone, and theme.

import type { Metadata, Viewport } from "next";
import { installIdentity } from "@/server/install";
import type { ReactNode } from "react";
import { PAGE_ICONS } from "../page-icons";
import { DisplaySurface } from "./surface";

// Rendered per request, never at build: the root layout formats in the household's locale and time zone and paints
// in its theme and accent, which the build, with no database, would freeze at English, UTC, and the defaults (#137).
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

/**
 * The display's metadata, named for the environment.
 *
 * @returns The manifest link and the iOS home-screen settings.
 */
export function generateMetadata(): Metadata {
  const { name } = installIdentity();
  return {
    manifest: "/manifests/display.webmanifest",
    appleWebApp: { capable: true, title: `${name} Display` },
    // All of them, not only the touch icon: a layout's `icons` replaces the root's whole (#1186).
    icons: PAGE_ICONS,
  };
}

/**
 * The page, on the display surface.
 *
 * @param props - The page.
 * @param props.children - The page.
 */
export default function DisplayLayout({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <DisplaySurface />
      {children}
    </>
  );
}
