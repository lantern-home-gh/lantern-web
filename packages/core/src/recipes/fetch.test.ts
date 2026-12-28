// fetch.test.ts: fetching a recipe page through the real guarded fetch against a 127.0.0.1 server.

// The headers sent, the final address after redirects, each failing status's code, the size cap by Content-Length and
// while streaming, HTML only (sniffed without a Content-Type), a windows-1252 page, the deadline, the SSRF guard, and
// Facebook's mobile hosts fetched from www.facebook.com.

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { RECIPE_IMPORT_ERROR_CODES } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchRecipePage, RecipeFetchError, type RecipeFetchOptions } from "./fetch";
import { RECIPE_IMPORT_MESSAGES, toImportError } from "./messages";

const PAGE = "<!doctype html><html><head><title>Soup</title></head><body>Soup</body></html>";
const WINDOWS_1252 = readFileSync(new URL("fixtures/windows-1252.html", import.meta.url));

let server: http.Server;
let base = "";
let seen: http.IncomingHttpHeaders = {};

beforeAll(async () => {
  server = http.createServer((request, response) => {
    seen = request.headers;
    const path = request.url ?? "/";
    const status = /^\/status\/(\d+)$/.exec(path)?.[1];
    if (status !== undefined) {
      response.writeHead(Number(status)).end();
    } else if (path === "/moved") {
      response.writeHead(302, { Location: "/moved-again" }).end();
    } else if (path === "/moved-again") {
      response.writeHead(301, { Location: "/recipe" }).end();
    } else if (path === "/big") {
      response.writeHead(200, { "Content-Type": "text/html", "Content-Length": "9000000" });
      response.end();
    } else if (path === "/stream") {
      // No Content-Length: the cap has to trip while reading.
      response.writeHead(200, { "Content-Type": "text/html" });
      response.end(`${PAGE}${" ".repeat(4000)}`);
    } else if (path === "/json") {
      response.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    } else if (path === "/untyped") {
      response.writeHead(200).end(PAGE);
    } else if (path === "/untyped-bom") {
      response.writeHead(200).end(`\uFEFF\n${PAGE}`);
    } else if (path === "/untyped-text") {
      response.writeHead(200).end("just some text");
    } else if (path === "/latin") {
      response.writeHead(200, { "Content-Type": "text/html" }).end(WINDOWS_1252);
    } else if (path === "/slow") {
      // Never answers; the deadline ends it.
    } else {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE);
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => {
    server.close(resolve);
  });
});

const options: RecipeFetchOptions = {
  allowPrivateHosts: ["127.0.0.1"],
  locale: "en-GB",
  version: "1.2.3",
};

/**
 * The code a fetch fails with.
 *
 * @param url - The link.
 * @param extra - Options over the defaults.
 * @returns The code.
 */
async function codeOf(url: string, extra: Partial<RecipeFetchOptions> = {}): Promise<string> {
  try {
    await fetchRecipePage(url, { ...options, ...extra });
  } catch (error) {
    if (error instanceof RecipeFetchError) return error.code;
    throw error;
  }
  throw new Error("The fetch succeeded.");
}

describe("fetchRecipePage", () => {
  it("MEAL-3: sends an HTML Accept, the household's language, and an honest user agent", async () => {
    const page = await fetchRecipePage(`${base}/recipe`, options);
    expect(page.html).toContain("<title>Soup</title>");
    expect(seen.accept).toMatch(/^text\/html/);
    expect(seen["accept-language"]).toBe("en-GB,en;q=0.9,*;q=0.5");
    expect(seen["user-agent"]).toBe("Lantern/1.2.3 (self-hosted family hub; recipe import)");
  });

  it("MEAL-3: answers with the address after a 302 then a 301", async () => {
    expect((await fetchRecipePage(`${base}/moved`, options)).finalUrl).toBe(`${base}/recipe`);
  });

  it.each([
    [404, "not_found"],
    [410, "not_found"],
    [403, "forbidden"],
    [429, "rate_limited"],
    [503, "server_error"],
  ])("MEAL-3: maps %i to %s", async (status, code) => {
    expect(await codeOf(`${base}/status/${String(status)}`)).toBe(code);
  });

  it("MEAL-3: refuses a page over the cap by Content-Length, and while streaming one without", async () => {
    expect(await codeOf(`${base}/big`)).toBe("too_large");
    expect(await codeOf(`${base}/stream`, { maxBytes: 1000 })).toBe("too_large");
    expect((await fetchRecipePage(`${base}/stream`, options)).html).toContain("Soup");
  });

  it("MEAL-3: takes only web pages, sniffing one sent without a Content-Type", async () => {
    expect(await codeOf(`${base}/json`)).toBe("not_html");
    expect((await fetchRecipePage(`${base}/untyped`, options)).html).toContain("Soup");
    expect((await fetchRecipePage(`${base}/untyped-bom`, options)).html).toContain("Soup");
    expect(await codeOf(`${base}/untyped-text`)).toBe("not_html");
  });

  it("MEAL-3: reads a windows-1252 page declared only by its meta tag", async () => {
    expect((await fetchRecipePage(`${base}/latin`, options)).html).toContain("Crème brûlée");
  });

  it("MEAL-3: gives up after the deadline, and on the caller's signal", async () => {
    expect(await codeOf(`${base}/slow`, { timeoutMs: 200 })).toBe("timeout");
    expect(await codeOf(`${base}/slow`, { signal: AbortSignal.timeout(200) })).toBe("timeout");
  });

  it("MEAL-3: fetches a link on Facebook's mobile hosts from www.facebook.com, which shows the post signed out", async () => {
    const asked: string[] = [];
    const fake: typeof fetch = (input) => {
      asked.push(input instanceof Request ? input.url : input.toString());
      return Promise.resolve(new Response(PAGE, { headers: { "Content-Type": "text/html" } }));
    };
    for (const host of ["m", "mbasic", "touch", "www"]) {
      await fetchRecipePage(`https://${host}.facebook.com/reel/1234567890/?mibextid=x`, {
        ...options,
        fetch: fake,
      });
    }
    await fetchRecipePage("https://m.example.com/recipe", { ...options, fetch: fake });
    expect(asked).toEqual([
      ...Array.from({ length: 4 }, () => "https://www.facebook.com/reel/1234567890/?mibextid=x"),
      "https://m.example.com/recipe",
    ]);
  });

  it("MEAL-3: refuses a private address unless it is allowlisted, and links that aren't web links", async () => {
    expect(await codeOf(`${base}/recipe`, { allowPrivateHosts: [] })).toBe("private_address");
    expect(await codeOf("file:///etc/passwd")).toBe("invalid_link");
    expect(await codeOf("not a link")).toBe("invalid_link");
  });
});

describe("RECIPE_IMPORT_MESSAGES", () => {
  it("has a sentence for every code, as a 422 with the code", () => {
    for (const code of RECIPE_IMPORT_ERROR_CODES) {
      expect(RECIPE_IMPORT_MESSAGES[code]).toMatch(/\.$/);
      expect(toImportError(code)).toMatchObject({ code, message: RECIPE_IMPORT_MESSAGES[code] });
    }
  });
});
