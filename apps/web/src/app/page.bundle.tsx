// page.bundle.tsx: the static bundle's one page, `index.html`: the phone app's (docs/decisions/979-app-bundle.md), or
// the browser demo's when built with LANTERN_DEMO (docs/decisions/1296-demo-page.md).

import dynamic from "next/dynamic";
import { BundleApp } from "./app/bundle-app";

// Only in the demo's build: LANTERN_DEMO is inlined, so the phone app's build drops the branch and its chunk.
const DemoApp =
  process.env.LANTERN_DEMO === "1"
    ? dynamic(() => import("./app/demo-app").then((module) => module.DemoApp))
    : null;

/**
 * The page.
 *
 * @returns The phone app's app, or the demo's.
 */
export default function BundlePage() {
  return DemoApp === null ? <BundleApp /> : <DemoApp />;
}
