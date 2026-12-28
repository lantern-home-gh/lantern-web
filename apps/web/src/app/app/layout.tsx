// layout.tsx: the app's head: its manifest, so a computer or phone installs it as its own app, and the home-screen icon
// iOS uses instead of the manifest's.

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { installIdentity } from "@/server/install";
import { PAGE_ICONS } from "../page-icons";

/**
 * The app's metadata, named for the environment.
 *
 * @returns The manifest link and the iOS home-screen settings.
 */
export function generateMetadata(): Metadata {
  const { name } = installIdentity();
  return {
    manifest: "/manifests/app.webmanifest",
    appleWebApp: { capable: true, title: name },
    // All of them, not only the touch icon: a layout's `icons` replaces the root's whole (#1186).
    icons: PAGE_ICONS,
  };
}

/**
 * Passes the page through; the metadata above is the point of this file.
 *
 * @param props - The page.
 * @param props.children - The page.
 */
export default function AppLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
