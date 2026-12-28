// route.ts: the web app manifests: /manifests/app.webmanifest for the app and /manifests/display.webmanifest for wall
// displays, named and coloured for the environment.

import { NotFoundError } from "@app/core";
import * as z from "zod";
import { installIdentity } from "@/server/install";
import { defineRoute } from "@/server/route";

// Read per request: one image serves prod and dev, so the environment isn't known at build time.
export const dynamic = "force-dynamic";

const SURFACES = {
  "app.webmanifest": { path: "/app", suffix: "", display: "standalone" },
  "display.webmanifest": { path: "/display", suffix: " Display", display: "fullscreen" },
} as const;

/**
 * Answers with one surface's manifest.
 *
 * @throws NotFoundError for any other file name.
 */
export const GET = defineRoute<undefined, undefined, { file: string }>({
  method: "GET",
  auth: "public",
  params: z.object({ file: z.string() }),
  handler: ({ params }) => {
    const surface = SURFACES[params.file as keyof typeof SURFACES] as
      (typeof SURFACES)[keyof typeof SURFACES] | undefined;
    if (surface === undefined) throw new NotFoundError("No such manifest.");
    const identity = installIdentity();
    const name = `${identity.name}${surface.suffix}`;
    const manifest = {
      // The id keeps the app and a display separate apps on a device that installs both.
      id: surface.path,
      name,
      short_name: name,
      start_url: surface.path,
      scope: "/",
      display: surface.display,
      background_color: identity.background,
      theme_color: identity.color,
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        {
          src: "/icons/maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    };
    return Response.json(manifest, {
      headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
    });
  },
});
