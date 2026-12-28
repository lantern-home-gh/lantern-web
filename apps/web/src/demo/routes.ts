// routes.ts: the demo's route table: /api/v1's route files as paths with params, and the lookup Next.js would do.

import type { NextRouteContext } from "@/server/route";

/** The HTTP methods a route file may export. */
export const ROUTE_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** One of {@link ROUTE_METHODS}. */
export type RouteMethod = (typeof ROUTE_METHODS)[number];

/** A route file's exports: a handler for each method it answers. */
export type RouteModule = Partial<
  Record<RouteMethod, (request: Request, context: NextRouteContext) => Promise<Response>>
>;

/** A route file in the table. */
export interface DemoRoute {
  /** Its folder under `app/api/v1/`, such as `events/[id]`: the key the demo's choices use. */
  readonly dir: string;
  readonly module: RouteModule;
}

/** A request's route, with the values of its folder's `[param]` segments. */
export interface RouteMatch {
  readonly route: DemoRoute;
  readonly params: Readonly<Record<string, string>>;
}

/** What `[name]` looks like in a folder name. */
const PARAM = /^\[(\w+)\]$/;

/**
 * Finds the route for a path, as Next.js's router would: segment by segment, a folder named for the segment winning
 * over a `[param]` one, which takes any one segment. Catch-all folders (`[...name]`) aren't matched; /api/v1 has none.
 *
 * @param routes - The table.
 * @param pathname - The path after `/api/v1/`, such as `events/0190…`, already split on `/` and not decoded.
 * @returns The route and its params, or `null` for a path no route answers.
 */
export function matchRoute(routes: readonly DemoRoute[], pathname: string): RouteMatch | null {
  const segments = pathname.split("/").filter((segment) => segment !== "");
  let best: { match: RouteMatch; score: number[] } | null = null;
  for (const route of routes) {
    const folders = route.dir.split("/");
    if (folders.length !== segments.length) continue;
    const params: Record<string, string> = {};
    // One entry per segment: 1 for a folder named for it, 0 for a param, so the literal match sorts first.
    const score: number[] = [];
    const matches = folders.every((folder, index) => {
      const segment = segments[index] ?? "";
      const param = PARAM.exec(folder);
      if (param?.[1] !== undefined) {
        params[param[1]] = decodeURIComponent(segment);
        score.push(0);
        return true;
      }
      score.push(1);
      return folder === segment;
    });
    if (matches && (best === null || beats(score, best.score))) {
      best = { match: { route, params }, score };
    }
  }
  return best?.match ?? null;
}

/**
 * Whether one match's segments are more specific than another's, comparing from the first segment.
 *
 * @param score - One match's per-segment scores.
 * @param other - The other's.
 * @returns True when the first differing segment is literal in `score` and a param in `other`.
 */
function beats(score: readonly number[], other: readonly number[]): boolean {
  for (const [index, value] of score.entries()) {
    const theirs = other[index] ?? 0;
    if (value !== theirs) return value > theirs;
  }
  return false;
}

/**
 * The folder of a route file, as {@link DemoRoute.dir} names it.
 *
 * @param file - The file's path, with `/` separators, from anywhere above `app/api/v1/`.
 * @returns Its folder under `app/api/v1/`.
 * @throws Error for a path that isn't a route file under `app/api/v1/`.
 */
export function routeDir(file: string): string {
  const match = /app\/api\/v1\/(.+)\/route\.ts$/.exec(file);
  if (match?.[1] === undefined) throw new Error(`Not an /api/v1 route file: ${file}`);
  return match[1];
}
