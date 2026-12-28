// worker.ts: the demo's server worker, the script `bun run build:demo` bundles: Lantern's server, serving the page.

import "./globals";
import { bootDemoServer } from "./bundle";
import { TIME_ZONE_PARAM, type DemoPort, type FromWorker, type ToWorker } from "./protocol";
import { serveDemo } from "./serve";

// The worker shares the page's origin, the app's address. Bun's workers have no location, so the smoke check
// (scripts/demo-smoke.ts) gives one of its own.
const { location } = self as { location?: { origin: string; search: string } };
// The page names the visitor's time zone in the worker's address (demo-app.tsx), and the server seeds the household
// in it; an address without one falls back to the worker's own.
const timeZone =
  new URLSearchParams(location?.search ?? "").get(TIME_ZONE_PARAM) ??
  Intl.DateTimeFormat().resolvedOptions().timeZone;
serveDemo(self as unknown as DemoPort<FromWorker, ToWorker>, () =>
  bootDemoServer(location?.origin ?? "http://localhost", timeZone),
);
