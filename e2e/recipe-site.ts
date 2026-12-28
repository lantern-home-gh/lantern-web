// recipe-site.ts: a recipe website for the E2E tests, served by the test process on the test network so the app imports
// from it and never from the internet.

// The recipe pages from packages/core's fixtures, their links rewritten to this server, and every image they name
// answered with e2e/fixtures/recipe-photo.jpg.

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { APIRequestContext } from "@playwright/test";

const PHOTO = readFileSync(new URL("fixtures/recipe-photo.jpg", import.meta.url));

/** The fixture pages' own hosts, which the server rewrites to itself, in plain and JSON-escaped (`\/`) form. */
const FIXTURE_HOSTS = ["https://kitchen.example.com", "https://blog.example.org"] as const;

/** The running site. */
export interface RecipeSite {
  /** `http://test:<port>`: `test` is this container on the test network, the one private host the app may fetch. */
  readonly origin: string;
  /** Every path the app asked for, pages and images, in order. */
  readonly requested: readonly string[];
  /**
   * A fixture page's address on this site.
   *
   * @param fixture - Its file name in packages/core/src/recipes/fixtures, such as `wprm-yoast-graph.html`.
   */
  readonly page: (fixture: string) => string;
  readonly close: () => Promise<void>;
}

/**
 * Starts the site on a free port (a fixed one could collide with another listener).
 *
 * @returns The site, to close afterwards.
 */
export async function startRecipeSite(): Promise<RecipeSite> {
  const requested: string[] = [];
  let origin = "";
  const server = http.createServer((request, response) => {
    const path = request.url ?? "/";
    requested.push(path);
    const page = /^\/pages\/([a-z0-9-]+\.html)$/.exec(path)?.[1];
    if (page !== undefined) {
      let html = readFileSync(
        new URL(`../packages/core/src/recipes/fixtures/${page}`, import.meta.url),
        "utf8",
      );
      for (const host of FIXTURE_HOSTS) {
        html = html
          .replaceAll(host, origin)
          .replaceAll(host.replaceAll("/", "\\/"), origin.replaceAll("/", "\\/"));
      }
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
      return;
    }
    if (/\.(jpe?g|png|webp)$/i.test(path)) {
      response.writeHead(200, { "Content-Type": "image/jpeg" }).end(PHOTO);
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "0.0.0.0", resolve);
  });
  origin = `http://test:${String((server.address() as AddressInfo).port)}`;
  return {
    origin,
    requested,
    page: (fixture) => `${origin}/pages/${fixture}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

/**
 * Turns the household's recipe import on or off, keeping every other setting (PUT /settings takes them all).
 *
 * @param request - A request context signed in as an admin.
 * @param on - Whether import should be on.
 * @returns Whether it was on before, to put back afterwards.
 */
export async function setRecipeImport(request: APIRequestContext, on: boolean): Promise<boolean> {
  const household = (await (await request.get("/api/v1/household")).json()) as {
    name: string;
    timezone: string;
    locale: string;
    timeFormat: string;
    weekStart: number;
    units: string;
    location: unknown;
    settings: Record<string, unknown> & { recipeImport: boolean };
  };
  const { name, timezone, locale, timeFormat, weekStart, units, location, settings } = household;
  const response = await request.put("/api/v1/settings", {
    data: {
      name,
      timezone,
      locale,
      timeFormat,
      weekStart,
      units,
      location,
      settings: { ...settings, recipeImport: on },
    },
  });
  if (!response.ok()) throw new Error(`PUT /settings answered ${String(response.status())}`);
  return settings.recipeImport;
}
