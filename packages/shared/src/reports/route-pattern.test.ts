// route-pattern.test.ts: screens named by their route's pattern, every id, date, and token replaced, nothing else of
// the address kept.

import { describe, expect, it } from "vitest";
import {
  routePattern,
  routePatternSchema,
  serverRoutePattern,
  serverRoutePatternSchema,
} from "./route-pattern";

describe("routePattern", () => {
  it("TEL-2: replaces ids, dates, and tokens with :id, and keeps the routes' own words", () => {
    expect(routePattern("/app/lists/0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a")).toBe("/app/lists/:id");
    expect(routePattern("/app/meals/recipes/0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a/edit")).toBe(
      "/app/meals/recipes/:id/edit",
    );
    expect(routePattern("/display/calendar/2026-11-18")).toBe("/display/calendar/:id");
    expect(routePattern("/app/budget/import")).toBe("/app/budget/import");
    expect(routePattern("/app")).toBe("/app");
  });

  // A query string or fragment can carry a search someone typed, or a date.
  it("TEL-2: drops the query string, the fragment, and the origin", () => {
    expect(routePattern("/app/meals/recipes?q=grandma%27s+pie&tag=xmas")).toBe(
      "/app/meals/recipes",
    );
    expect(routePattern("https://lantern.example/app/budget?month=2026-11#top")).toBe(
      "/app/budget",
    );
  });

  it("TEL-2: makes :id of anything with a capital, a digit, or past a word's length", () => {
    expect(routePattern("/app/lists/Groceries")).toBe("/app/lists/:id");
    expect(routePattern("/app/photos/abc123")).toBe("/app/photos/:id");
    expect(routePattern(`/app/lists/${"a".repeat(31)}`)).toBe("/app/lists/:id");
  });

  it("TEL-2: answers nothing outside the app and the display, and cuts a deep address", () => {
    expect(routePattern("/upload/abc123")).toBeNull();
    expect(routePattern("/")).toBeNull();
    expect(routePattern("/app/a/b/c/d/e/f/g/h")).toBe("/app/a/b/c/d/e/f");
  });

  it("TEL-2: the schema takes only a pattern: no id, digit, query string, or other root", () => {
    for (const ok of [
      "/app",
      "/app/lists/:id",
      "/display/chores/rewards",
      "/app/more/settings/linked-households",
    ]) {
      expect(routePatternSchema.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of [
      "/app/lists/0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a",
      "/app/lists/Groceries",
      "/app/meals?date=2026-11-18",
      "/setup",
      "app/lists",
      "/app/lists/:name",
    ]) {
      expect(routePatternSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe("serverRoutePattern", () => {
  it("TEL-3: names a route's 500 by its pattern, every parameter and value as :id", () => {
    expect(serverRoutePattern("/api/v1/lists/:listId/items/:itemId")).toBe(
      "/api/v1/lists/:id/items/:id",
    );
    expect(serverRoutePattern("/api/v1/upload/abcDEF123")).toBe("/api/v1/upload/:id");
    expect(serverRoutePattern("/feeds/:file")).toBe("/feeds/:id");
    for (const path of ["/api/v1/lists/:listId", "/healthz", "/"]) {
      expect(serverRoutePatternSchema.safeParse(serverRoutePattern(path)).success).toBe(true);
    }
    expect(serverRoutePatternSchema.safeParse("/api/v1/lists/Grandma").success).toBe(false);
  });
});
