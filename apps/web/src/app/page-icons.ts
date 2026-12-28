// page-icons.ts: the favicon and the iOS home-screen icon every page links to, drawn per environment by the icon route
// (src/app/icons/[file]/route.tsx).

import type { Metadata } from "next";

/**
 * The icons, for every layout's metadata. NOTE: a layout that sets `icons` sets all of them: Next.js replaces a parent
 * layout's `icons` with a child's whole, so `/app` and `/display`, which set only the touch icon, linked no favicon
 * (#1186). The 192 px icon serves high-density tabs; the 32 px one the rest.
 */
export const PAGE_ICONS = {
  icon: [
    { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  ],
  apple: "/icons/apple-touch-180.png",
} satisfies Metadata["icons"];
