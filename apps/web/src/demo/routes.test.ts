// routes.test.ts: the demo's route lookup, and its choice for every /api/v1 route file.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_ROUTES } from "./choices";
import { ROUTE_METHODS, matchRoute, routeDir, type DemoRoute } from "./routes";

const API = join(import.meta.dirname, "../app/api/v1");

/**
 * Every route file under `app/api/v1/`, with the methods it exports, read from its source.
 *
 * @returns Each route's folder and methods.
 */
function routeFiles(): { dir: string; methods: string[] }[] {
  return readdirSync(API, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith("route.ts"))
    .map((file) => {
      const source = readFileSync(join(API, file), "utf8");
      const methods = ROUTE_METHODS.filter((method) =>
        new RegExp(`^export const ${method}\\b`, "m").test(source),
      );
      return { dir: routeDir(`app/api/v1/${file.replaceAll("\\", "/")}`), methods };
    });
}

/**
 * A route for the lookup tests, answering nothing.
 *
 * @param dir - Its folder.
 * @returns The route.
 */
function route(dir: string): DemoRoute {
  return { dir, module: {} };
}

describe("matchRoute", () => {
  const routes = [
    "events",
    "events/[id]",
    "lists/[id]/items/restore",
    "lists/[id]/items/[itemId]",
  ].map(route);

  it("finds a literal route and a route with params", () => {
    expect(matchRoute(routes, "events")?.route.dir).toBe("events");
    expect(matchRoute(routes, "events/0190abcd")).toEqual({
      route: routes[1],
      params: { id: "0190abcd" },
    });
  });

  // restore and [itemId] both match lists/x/items/restore; Next.js picks the folder named for the segment.
  it("prefers a folder named for the segment over a param", () => {
    expect(matchRoute(routes, "lists/l1/items/restore")?.route.dir).toBe(
      "lists/[id]/items/restore",
    );
    expect(matchRoute(routes, "lists/l1/items/i1")?.params).toEqual({ id: "l1", itemId: "i1" });
  });

  it("decodes params and finds nothing for an unknown path", () => {
    expect(matchRoute(routes, "events/a%20b")?.params).toEqual({ id: "a b" });
    expect(matchRoute(routes, "events/a/b")).toBeNull();
    expect(matchRoute(routes, "nothing")).toBeNull();
  });
});

describe("the demo's choices", () => {
  // A new route without a choice would be served by default and fail in the browser, so the table must name it.
  it("SITE-6: names every route file, and only those", () => {
    const dirs = routeFiles().map((file) => file.dir);
    expect(Object.keys(DEMO_ROUTES).sort()).toEqual(dirs.sort());
  });

  it("chooses per method only the methods a route exports", () => {
    for (const { dir, methods } of routeFiles()) {
      const choice = DEMO_ROUTES[dir];
      if (typeof choice === "object") {
        expect([dir, Object.keys(choice).sort()]).toEqual([dir, [...methods].sort()]);
      }
    }
  });
});
