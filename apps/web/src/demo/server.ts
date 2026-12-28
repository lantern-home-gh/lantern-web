// server.ts: the demo's server: Lantern's own route handlers answering from PGlite in the visitor's browser.

// It boots the way a new install would, with the demo household in place of setup: the migrations, the demo seed for
// today, and an app token for the demo's admin, which the page hands to the app as a phone app's host would
// (docs/decisions/979-app-bundle.md), with a paired display's token for the wall display. Requests then run one at a time: the database adapter nests transactions on
// PGlite's one session, which holds only while no two requests interleave (packages/core/src/db/pglite.ts).

import type { PGlite } from "@electric-sql/pglite";
import {
  createAppToken,
  createPairedDisplay,
  createSilentLogger,
  DEMO_TIME_ZONE,
  seedDemo,
  setDb,
} from "@app/core";
import { applyMigrations, createPgliteDb, listenToChanges, type Migration } from "@app/core/pglite";
import { isTimeZone, PROBLEM_CONTENT_TYPE, type Problem } from "@app/shared";
import { createStreamRoute } from "@/app/api/v1/stream/route";
import { demoServes } from "./choices";
import { ROUTE_METHODS, matchRoute, type DemoRoute, type RouteMethod } from "./routes";

/** What the demo's server runs on. */
export interface DemoServerOptions {
  /** A new, empty database. */
  readonly pglite: PGlite;
  /** Every migration, in name order. */
  readonly migrations: readonly Migration[];
  /** The route files, as the build or a test collects them. */
  readonly routes: readonly DemoRoute[];
  /** The page's origin, as the app's address. */
  readonly origin: string;
  /** The visitor's time zone, which the demo household is seeded in (see {@link demoTimeZone}). */
  readonly timeZone?: string;
}

/** The running server. */
export interface DemoServer {
  /** The demo's admin's app token, for the app's host to send as a bearer. */
  readonly token: string;
  /** The demo's wall display's token, for the display's host to send as a bearer (#1582). */
  readonly displayToken: string;
  /**
   * Answers one request, after any before it.
   *
   * @param request - A request whose path holds `/api/v1/`.
   * @returns The route's response, or a problem.
   */
  handle(request: Request): Promise<Response>;
}

/** The titles of the statuses this module answers with. */
const TITLES: Readonly<Record<number, string>> = {
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
};

/** Where `/api/v1/` starts in a request's path; the page's address for the server may put anything before it. */
const API_PREFIX = "/api/v1/";

/**
 * The zone the demo household lives in: the visitor's, so the family's 8 AM drop-off reads as the visitor's 8 AM and
 * the household's today is theirs, as the app formats in the household's zone. A zone the household's schema would
 * refuse (`isTimeZone`), which every read of `/household` checks, or none, keeps the seed's own.
 *
 * @param candidate - The visitor's zone, as the page's browser named it.
 * @returns A zone the household can keep.
 */
export function demoTimeZone(candidate: string | undefined): string {
  return candidate !== undefined && isTimeZone(candidate) ? candidate : DEMO_TIME_ZONE;
}

/**
 * Boots the demo's server: the database migrated and seeded with the demo household for today in the visitor's zone,
 * and the demo's admin signed in through an app token.
 *
 * @param options - The database, the migrations, the routes, the page's origin, and the visitor's time zone.
 * @returns The server.
 * @throws Whatever a migration, the seed, or the token throws.
 * Side effects: sets `process.env`'s secret key, address, environment, and data directory for this runtime, points
 * `getDb()` at the PGlite database, writes the demo household and its placeholder photos, creates the token, and
 * LISTENs for change notices for the change stream.
 */
export async function startDemoServer(options: DemoServerOptions): Promise<DemoServer> {
  // A new secret each boot: it signs this runtime's sessions and media tickets, and encrypts nothing kept.
  const secret = new Uint8Array(32);
  crypto.getRandomValues(secret);
  Object.assign(process.env, {
    APP_SECRET_KEY: Array.from(secret, (byte) => byte.toString(16).padStart(2, "0")).join(""),
    APP_BASE_URL: options.origin,
    // prod: no environment banner, no components gallery, and no Reset to demo; the page says it's a demo instead.
    APP_ENV: "prod",
    APP_DATA_DIR: "/data",
  });

  await applyMigrations(options.pglite, options.migrations);
  const db = createPgliteDb(options.pglite);
  setDb(db);
  const seeded = await seedDemo(db, {
    env: process.env,
    logger: createSilentLogger(),
    timeZone: demoTimeZone(options.timeZone),
  });
  const { token } = await createAppToken(db, {
    email: seeded.email,
    password: seeded.password,
    name: "Lantern demo",
  });
  // The demo's wall display, paired at once since the page can't show a code to approve; it holds the token itself.
  const admin = await db.member.findFirstOrThrow({
    where: { role: "admin" },
    select: { id: true },
  });
  const display = await createPairedDisplay(db, {
    name: "Kitchen display",
    pairedByMemberId: admin.id,
  });

  // The change stream relays PGlite's own notices instead of the server's LISTEN connection, which the demo hasn't.
  const changes = listenToChanges(options.pglite);
  await changes.ready;
  // NOTE: no periodic check of the caller. It would query from a timer, outside the queue below, and releasing that
  // lone query's savepoint would also release a savepoint a request opened meanwhile, breaking the request's
  // transaction. Nothing the check guards against can happen here: the demo's one token can't be revoked (choices.ts
  // leaves out revoking app tokens and changing passwords), and with pairing left out no display holds a stream, so
  // the stream's check on a display's revocation never runs either.
  const stream = createStreamRoute({ listener: () => changes, build: "demo", recheckMs: null });
  const routes = options.routes.map((route) =>
    route.dir === "stream" ? { dir: route.dir, module: { GET: stream } } : route,
  );

  let tail: Promise<unknown> = Promise.resolve();
  return {
    token,
    displayToken: display.token,
    handle(request) {
      const turn = tail.then(() => answer(routes, request));
      tail = turn.catch(() => undefined);
      return turn;
    },
  };
}

/**
 * Answers a request through its route's handler, or with a problem when no route answers it or the demo leaves it
 * out.
 *
 * @param routes - The route table.
 * @param request - The request.
 * @returns The response.
 */
async function answer(routes: readonly DemoRoute[], request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const start = pathname.indexOf(API_PREFIX);
  const match = start === -1 ? null : matchRoute(routes, pathname.slice(start + API_PREFIX.length));
  if (match === null) return problem(404, "not_found", "No route answers this address.");
  const method = ROUTE_METHODS.find((candidate) => candidate === request.method);
  const handler = method === undefined ? undefined : match.route.module[method];
  if (method === undefined || handler === undefined) {
    return problem(
      405,
      "method_not_allowed",
      `This route doesn't answer ${request.method} requests.`,
    );
  }
  if (!demoServes(match.route.dir, method satisfies RouteMethod)) {
    return problem(
      403,
      "demo_unavailable",
      "This isn't available in the demo, which runs in your browser.",
    );
  }
  return handler(request, { params: Promise.resolve(match.params) });
}

/**
 * A problem+json response, as the route wrapper writes them.
 *
 * @param status - The HTTP status.
 * @param code - The machine-readable code.
 * @param detail - What went wrong, in words.
 * @returns The response.
 */
function problem(status: number, code: string, detail: string): Response {
  const body: Problem = {
    type: "about:blank",
    title: TITLES[status] ?? "Error",
    status,
    detail,
    code,
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": PROBLEM_CONTENT_TYPE },
  });
}
