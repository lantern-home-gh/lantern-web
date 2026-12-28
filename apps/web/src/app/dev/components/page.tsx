// page.tsx: /dev/components, the components gallery (SPEC Section 8.2): every component in both themes at each display
// size. Served only outside production; in prod it is a 404, decided on the server.

import { getAppEnv } from "@app/core";
import { notFound } from "next/navigation";
import { Gallery } from "./gallery";

// APP_ENV is read per request, never at build time.
export const dynamic = "force-dynamic";

/**
 * The gallery page, or a 404 in production.
 *
 * @returns The gallery.
 * @throws Next.js's not-found signal when `APP_ENV` is `prod`.
 */
export default function ComponentsGalleryPage() {
  if (getAppEnv() === "prod") notFound();
  return <Gallery />;
}
