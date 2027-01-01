// route.ts: /serwist/sw.js and its source map, generated once at build time. Serwist's Turbopack route bundles
// src/app/sw.ts with esbuild and injects the precache list: the build's static files and the two shells.

import { randomUUID } from "node:crypto";
import { createSerwistRoute } from "@serwist/turbopack";

// The shells' HTML changes with every build (it names the build's chunks), so their revision is the build's commit,
// or a fresh id for a build without one; either way a new build re-fetches them.
const revision =
  process.env.APP_BUILD_SHA !== undefined && process.env.APP_BUILD_SHA !== "unknown"
    ? process.env.APP_BUILD_SHA
    : randomUUID();

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute(
  {
    swSrc: "src/app/sw.ts",
    // The native esbuild the worker's build already installs, rather than esbuild-wasm.
    useNativeEsbuild: true,
    // A plain script rather than a module, so it registers as a classic worker (app/providers.tsx).
    esbuildOptions: { format: "iife" },
    // Serwist's default patterns leave out fonts; the bundled Figtree has to be there offline.
    globPatterns: [".next/static/**/*.{js,css,woff2,png,svg,ico,json,webmanifest}"],
    additionalPrecacheEntries: [
      { url: "/app?offline-shell", revision },
      { url: "/display?offline-shell", revision },
    ],
  },
);
