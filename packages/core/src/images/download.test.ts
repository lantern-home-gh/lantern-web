// download.test.ts: downloading a recipe's image through the real guarded fetch against a 127.0.0.1 server: the bytes
// from an allowlisted host.

// A private address without the allowlist and a redirect to the cloud metadata address refused; the size cap by
// Content-Length and while streaming; the deadline; and each failing status's code.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ImageDownloadError, downloadImage, type ImageDownloadOptions } from "./download";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
let server: http.Server;
let base = "";
let accept = "";

beforeAll(async () => {
  server = http.createServer((request, response) => {
    accept = request.headers.accept ?? "";
    const path = request.url ?? "/";
    if (path === "/photo.png") response.writeHead(200, { "Content-Type": "image/png" }).end(PNG);
    else if (path === "/metadata") {
      response.writeHead(302, { Location: "http://169.254.169.254/latest/" }).end();
    } else if (path === "/huge") {
      response.writeHead(200, { "Content-Length": String(16 * 1024 * 1024) }).end();
    } else if (path === "/stream") response.writeHead(200).end(new Uint8Array(5000));
    else if (path === "/gone") response.writeHead(404).end();
    else if (path !== "/slow") response.writeHead(500).end();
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

const options: ImageDownloadOptions = { allowPrivateHosts: ["127.0.0.1"], version: "1.2.3" };

/**
 * The code a download fails with.
 *
 * @param url - The address.
 * @param extra - Options over the defaults.
 * @returns The code.
 */
async function codeOf(url: string, extra: Partial<ImageDownloadOptions> = {}): Promise<string> {
  try {
    await downloadImage(url, { ...options, ...extra });
  } catch (error) {
    if (error instanceof ImageDownloadError) return error.code;
    throw error;
  }
  throw new Error("The download succeeded.");
}

describe("downloadImage", () => {
  it("MEAL-3: downloads from an allowlisted host, asking for images", async () => {
    expect([...(await downloadImage(`${base}/photo.png`, options))]).toEqual([...PNG]);
    expect(accept).toMatch(/^image\//);
  });

  it("MEAL-3: refuses a private address without the allowlist, and a redirect to the metadata address", async () => {
    expect(await codeOf(`${base}/photo.png`, { allowPrivateHosts: [] })).toBe("private_address");
    expect(await codeOf(`${base}/metadata`)).toBe("private_address");
    expect(await codeOf("ftp://example.com/x.png")).toBe("invalid_link");
  });

  it("MEAL-3: refuses an image over the cap, by Content-Length and while streaming", async () => {
    expect(await codeOf(`${base}/huge`)).toBe("too_large");
    expect(await codeOf(`${base}/stream`, { maxBytes: 1000 })).toBe("too_large");
  });

  it("MEAL-3: gives up after the deadline, and maps failing statuses", async () => {
    expect(await codeOf(`${base}/slow`, { timeoutMs: 200 })).toBe("timeout");
    expect(await codeOf(`${base}/gone`)).toBe("not_found");
    expect(await codeOf(`${base}/broken`)).toBe("server_error");
  });
});
