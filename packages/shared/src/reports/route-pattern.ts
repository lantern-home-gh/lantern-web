// route-pattern.ts: a screen's address as a usage report names it: the route's pattern, every id, date, and token in
// it replaced by `:id`, with no query string or fragment.

// TEL-2 (#1871, SPEC Section 6.21). A path's own words ("lists", "recipes", "new", "edit") come from the routers
// (`app/router.ts`, `display/router.ts`), so they say which screen and nothing about the household. Anything holding a
// digit or a capital, or longer than a word could be, is a value someone's data put there, and becomes `:id`.
import * as z from "zod";

/** The roots a screen can be under: the desktop and phone app, and the wall display. */
export const REPORT_ROOTS = ["app", "display"] as const;

/** A path segment that's a route's own word: lowercase letters, words joined by hyphens, at most 30 characters. */
const WORD = /^[a-z]+(?:-[a-z]+)*$/u;

/** The most segments a pattern keeps after its root; deeper screens are cut there. */
const MAX_SEGMENTS = 6;

/**
 * A route pattern as a report carries one: `/app` or `/display`, then words or `:id`, never a digit, a capital, or
 * anything else, so no id or text can ride in it.
 */
export const routePatternSchema = z
  .string()
  .max(200)
  .regex(/^\/(?:app|display)(?:\/(?:[a-z]+(?:-[a-z]+)*|:id)){0,6}$/u, "Not a route pattern");

/** A route pattern. */
export type RoutePattern = z.infer<typeof routePatternSchema>;

/**
 * The route pattern of an address in the app or on a display: the query string and fragment dropped, each segment kept
 * when it's one of the routes' own words, and `:id` in place of every other.
 *
 * @param path - A pathname or a whole address, such as `/app/lists/0192f0e1-…?store=1`.
 * @returns The pattern, such as `/app/lists/:id`; null for an address outside the app and the display.
 */
export function routePattern(path: string): RoutePattern | null {
  const pathname = path.replace(/^[a-z]+:\/\/[^/]*/iu, "").replace(/[?#].*$/u, "");
  const segments = pathname.split("/").filter((segment) => segment !== "");
  const [root, ...rest] = segments;
  if (root === undefined || !(REPORT_ROOTS as readonly string[]).includes(root)) return null;
  const kept = rest
    .slice(0, MAX_SEGMENTS)
    .map((segment) => (segment.length <= 30 && WORD.test(segment) ? segment : ":id"));
  return `/${[root, ...kept].join("/")}`;
}

/**
 * A server route's pattern as an error report names it, such as `/api/v1/lists/:id/items/:id`: words, `v1`, or
 * `:id`, never a value.
 */
export const serverRoutePatternSchema = z
  .string()
  .max(200)
  .regex(/^(?:\/(?:[a-z]+(?:-[a-z]+)*|v[0-9]|:id)){1,10}$/u, "Not a server route's pattern");

/**
 * A server route's pattern from its logged path, which names each parameter (`/api/v1/lists/:listId`): every
 * parameter becomes `:id`, and every segment that isn't a route's own word does too.
 *
 * @param path - The path with its parameters named, as the route wrapper logs it.
 * @returns The pattern, at most ten segments.
 */
export function serverRoutePattern(path: string): string {
  const segments = path
    .replace(/[?#].*$/u, "")
    .split("/")
    .filter((segment) => segment !== "")
    .slice(0, 10)
    .map((segment) =>
      /^v[0-9]$/u.test(segment) || (segment.length <= 30 && WORD.test(segment)) ? segment : ":id",
    );
  return segments.length === 0 ? "/:id" : `/${segments.join("/")}`;
}
