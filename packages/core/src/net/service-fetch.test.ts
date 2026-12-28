// service-fetch.test.ts: services at an admin's own address (list sync's and recipe import's) on a hosted instance
// go through the SSRF guard, and on a self-hosted install still reach the admin's LAN.

// Guards #1759: on a hosted instance any customer is a household's admin, and the hosting network holds the shared
// database and the other households, so an address there must be refused before any connection is made.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SyncTarget } from "../list-sync/target";
import type { RecipeBoxSource } from "../recipe-box/source";
import { createGrocyTarget } from "../integrations/grocy/client";
import { createHomeAssistantTarget } from "../integrations/home-assistant/client";
import { createMealieTarget } from "../integrations/mealie/client";
import { createMealieRecipeSource } from "../integrations/mealie/recipes";
import { createTandoorRecipeSource } from "../integrations/tandoor/recipes";
import { serviceFetch } from "./guarded-fetch";

let server: http.Server;
let port = 0;
/** The paths the local service was asked for, in order. */
const paths: string[] = [];

beforeAll(async () => {
  server = http.createServer((request, response) => {
    paths.push(request.url ?? "");
    if (request.url?.startsWith("/hop") === true) {
      // To the same server by a name that resolves to loopback, which the allowlist doesn't name.
      response.writeHead(302, { Location: `http://localhost:${String(port)}/api/states` }).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end("[]");
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
});

afterEach(() => {
  delete process.env.APP_PLAN;
  delete process.env.APP_ALLOW_PRIVATE_FETCH;
  paths.length = 0;
});

/**
 * The code a failed call threw.
 *
 * @param call - The call.
 * @returns Its error's code, or undefined when it succeeded.
 */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown as { code?: string },
  );
  return error?.code;
}

// List sync's three services, each reading its lists: the first call a sync, or its test, makes.
const TARGETS: readonly [string, (address: string) => SyncTarget][] = [
  ["Home Assistant", (address) => createHomeAssistantTarget({ address, token: "t" })],
  ["Grocy", (address) => createGrocyTarget({ address, token: "t" })],
  ["Mealie", (address) => createMealieTarget({ address, token: "t" })],
];

// Recipe import's two services, each listing the box.
const SOURCES: readonly [string, (address: string) => RecipeBoxSource][] = [
  ["Mealie", (address) => createMealieRecipeSource({ address, token: "t" })],
  ["Tandoor", (address) => createTandoorRecipeSource({ address, token: "t" })],
];

/**
 * The addresses a hosted household may not reach: loopback, private, link-local (cloud metadata), and a name that
 * resolves to loopback.
 *
 * @returns Them, the local service's port on the loopback ones, so a request that got through would be seen.
 */
function privateAddresses(): string[] {
  return [
    `http://127.0.0.1:${String(port)}`,
    `http://localhost:${String(port)}`,
    "http://10.0.0.5:8123",
    "http://192.168.1.20",
    "http://169.254.169.254",
    "http://[::1]:8123",
  ];
}

describe("serviceFetch", () => {
  it("is the global fetch on a self-hosted install, and the guard once APP_PLAN names any plan", () => {
    expect(serviceFetch(undefined)).toBe(fetch);
    expect(serviceFetch("  ")).toBe(fetch);
    expect(serviceFetch("free")).not.toBe(fetch);
    expect(serviceFetch("full")).not.toBe(fetch);
    // A mistyped plan still counts as hosted: the guard never opens by mistake.
    expect(serviceFetch("Pro")).not.toBe(fetch);
  });
});

describe.each(TARGETS)("list sync's %s on a hosted instance", (_name, target) => {
  it.each(["free", "full"])(
    "refuses every private address on %s, before connecting",
    async (plan) => {
      process.env.APP_PLAN = plan;
      for (const address of privateAddresses()) {
        expect(await codeOf(target(address).lists()), address).toBe("sync_unreachable");
      }
      expect(paths).toEqual([]);
    },
  );

  // A saved sync's writes come later, from the worker: each is checked as its reads are.
  it("refuses a saved sync's writes to a private address", async () => {
    process.env.APP_PLAN = "free";
    const sync = target(`http://127.0.0.1:${String(port)}`);
    expect(await codeOf(sync.add("list", "Milk"))).toBe("sync_unreachable");
    expect(await codeOf(sync.update("list", "1", { summary: "Milk", done: true }))).toBe(
      "sync_unreachable",
    );
    expect(await codeOf(sync.remove("list", "1"))).toBe("sync_unreachable");
    expect(paths).toEqual([]);
  });

  it("refuses a redirect to a private address, even from an allowlisted host", async () => {
    process.env.APP_PLAN = "free";
    process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";
    expect(await codeOf(target(`http://127.0.0.1:${String(port)}/hop`).lists())).toBe(
      "sync_unreachable",
    );
    // The first hop alone: the redirect's own address was never asked.
    expect(paths).toHaveLength(1);
    expect(paths[0]?.startsWith("/hop")).toBe(true);
  });

  it("reaches a host APP_ALLOW_PRIVATE_FETCH lists", async () => {
    process.env.APP_PLAN = "free";
    process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";
    await codeOf(target(`http://127.0.0.1:${String(port)}`).lists());
    expect(paths).toHaveLength(1);
  });
});

describe.each(SOURCES)("recipe import's %s on a hosted instance", (_name, source) => {
  it("refuses every private address, before connecting", async () => {
    process.env.APP_PLAN = "free";
    for (const address of privateAddresses()) {
      expect(await codeOf(source(address).recipes()), address).toBe("box_unreachable");
    }
    expect(await codeOf(source(`http://127.0.0.1:${String(port)}`).photo("/x.jpg"))).toBe(
      "box_unreachable",
    );
    expect(paths).toEqual([]);
  });

  it("refuses a redirect to a private address, even from an allowlisted host", async () => {
    process.env.APP_PLAN = "free";
    process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";
    expect(await codeOf(source(`http://127.0.0.1:${String(port)}/hop`).recipes())).toBe(
      "box_unreachable",
    );
    expect(paths).toHaveLength(1);
  });
});

describe("a self-hosted install", () => {
  // The admin owns the network there, and these services usually live on it (SPEC Section 10).
  it("still reaches the admin's own LAN address", async () => {
    for (const [name, target] of TARGETS) {
      paths.length = 0;
      await codeOf(target(`http://127.0.0.1:${String(port)}`).lists());
      expect(paths, name).toHaveLength(1);
    }
    for (const [name, source] of SOURCES) {
      paths.length = 0;
      await codeOf(source(`http://127.0.0.1:${String(port)}`).recipes());
      expect(paths, name).toHaveLength(1);
    }
  });
});
