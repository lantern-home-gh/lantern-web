// layout.bundle.tsx: the mobile app's bundle's root layout: the document around the app, built once as a static file.

// The web's root layout reads the household and the environment on the server; the bundle has no server, so this one
// carries only what needs none: the global styles, the design tokens, the theme script, and the font
// (docs/decisions/979-app-bundle.md).

import { designTokensCss } from "@app/shared";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { BootLoader } from "@/components/boot-loader";
import { ThemeScript } from "@/theme/theme-script";
import { figtree } from "./fonts";
import "./globals.css";

export const metadata: Metadata = { title: "Lantern" };

/** The phone's own width, drawn under the notch and the home indicator, which the shell's safe areas leave clear. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/** The tokens as a stylesheet, computed once at build time. */
const tokens = designTokensCss();

/**
 * Wraps the bundle's one page in the HTML document.
 *
 * @param props - The page.
 * @param props.children - The page.
 */
export default function BundleLayout({ children }: { readonly children: ReactNode }) {
  return (
    // suppressHydrationWarning: the theme script sets data-theme before React hydrates, and React must not undo it.
    <html lang="en" className={figtree.variable} suppressHydrationWarning>
      <head>
        <ThemeScript />
        <style>{tokens}</style>
      </head>
      <body>
        <BootLoader />
        {children}
      </body>
    </html>
  );
}
