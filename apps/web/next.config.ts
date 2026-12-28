// next.config.ts: Next.js settings for the web app (SPEC Section 4.6).

import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";
import createNextIntlPlugin from "next-intl/plugin";
import { corsRules } from "./src/server/cors";
import {
  CONTENT_SECURITY_POLICY,
  CONTENT_SECURITY_POLICY_SOURCE,
  SECURITY_HEADERS,
} from "./src/server/security-headers";

// The repository root. The app imports workspace packages from outside apps/web, so bundling and file tracing must
// start there.
const root = new URL("../..", import.meta.url).pathname;

const config: NextConfig = {
  // A self-contained server.js with only the files it needs, for the image's web role (#7).
  output: "standalone",
  outputFileTracingRoot: root,
  turbopack: { root },
  // Next.js compression can buffer streamed responses such as the SSE stream; the reverse proxy compresses instead.
  compress: false,
  poweredByHeader: false,
  // Lantern sizes its own renditions when it stores a photo, so every `next/image` is `unoptimized`, and the optimizer
  // at /_next/image would be attack surface and nothing more (#916).
  images: { unoptimized: true },
  // HSTS, nosniff, the referrer policy, and no framing, on every response (src/server/security-headers.ts, #918); the
  // fetch-only Content-Security-Policy on every path outside /api/, whose sandboxed file routes send their own (#1771);
  // and CORS on /api/v1 for the mobile app's own origins only (src/server/cors.ts).
  headers: () =>
    Promise.resolve([
      { source: "/:path*", headers: [...SECURITY_HEADERS] },
      {
        source: CONTENT_SECURITY_POLICY_SOURCE,
        headers: [{ key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY }],
      },
      ...corsRules().map((rule) => ({ ...rule, has: [...rule.has], headers: [...rule.headers] })),
    ]),
  // Workspace packages export their TypeScript source (docs/workspace.md).
  transpilePackages: ["@app/core", "@app/shared"],
  // The arm64 image's build skips Next.js's type check, the same output without it: CI's checks and the amd64 image's
  // build check that commit (docker/build-image.sh, docs/decisions/1287-arm64-build-only.md). Every other build checks.
  typescript: { ignoreBuildErrors: process.env.LANTERN_SKIP_TYPE_CHECK === "1" },
  // A release's image build makes the browser's source maps for GlitchTip (TEL-4); the Dockerfile takes them out of
  // what the web serves before the runtime image is made (docs/decisions/1875-source-maps.md). Every other build
  // makes none.
  productionBrowserSourceMaps: process.env.LANTERN_SOURCE_MAPS === "1",
  // Baked in at build time and reported by /healthz, so a deploy can confirm which build is live (OPS-2). The image
  // build passes them (#7); other builds report "dev" and "unknown".
  env: {
    APP_VERSION: process.env.APP_VERSION ?? "dev",
    APP_BUILD_SHA: process.env.APP_BUILD_SHA ?? "unknown",
  },
};

/**
 * The mobile app's bundle (`bun run build:bundle`, docs/decisions/979-app-bundle.md): the app's client as static files.
 * Only `*.bundle.tsx` files are its routes, so the server's pages and route handlers stay out; no server means no
 * headers, no next-intl request config (the bundle's page provides the messages), and no service worker.
 */
const bundleConfig: NextConfig = {
  output: "export",
  // Under dist/, which git, ESLint, and Prettier already leave alone. The browser demo is the same bundle with the
  // demo's page (LANTERN_DEMO, docs/decisions/1296-demo-page.md), built beside it.
  distDir: process.env.LANTERN_DEMO === "1" ? "dist/demo" : "dist/bundle",
  pageExtensions: ["bundle.tsx"],
  // The demo's image build skips the type check, as the arm64 image's does: the runtime image's amd64 build checks the
  // same commit (docker/Dockerfile's demo-build stage). The phone app's bundle, built from a release, checks.
  typescript: { ignoreBuildErrors: process.env.LANTERN_SKIP_TYPE_CHECK === "1" },
  turbopack: { root },
  images: { unoptimized: true },
  poweredByHeader: false,
  transpilePackages: ["@app/core", "@app/shared"],
  env: {
    APP_VERSION: process.env.APP_VERSION ?? "dev",
    // "unknown" never asks for a reload (lib/build.ts): the app's client is pinned to a release, and differs from the
    // server's build by design.
    APP_BUILD_SHA: "unknown",
    LANTERN_BUNDLE: "1",
    LANTERN_DEMO: process.env.LANTERN_DEMO ?? "",
  },
};

// next-intl: loads src/i18n/request.ts for every request (locale, time zone, and messages from the household).
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Serwist keeps esbuild, which bundles the service worker at build time (src/app/serwist/[path]/route.ts), out of the
// server bundle.
export default process.env.LANTERN_BUNDLE === "1"
  ? bundleConfig
  : withNextIntl(withSerwist(config));
