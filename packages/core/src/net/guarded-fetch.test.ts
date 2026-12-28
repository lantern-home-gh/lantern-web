// guarded-fetch.test.ts: the SSRF guard (SPEC Section 10) against a local server: private, loopback, link-local,
// mapped, NAT64, and IPv4-compatible addresses are blocked.

// A request to one fails before any connection unless its host is allowlisted; every redirect is checked; each request
// opens its own connection; the final address is kept; and bodies are decoded.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BlockedAddressError,
  allowedPrivateHosts,
  createGuardedFetch,
  isPrivateAddress,
} from "./guarded-fetch";

let server: http.Server;
let port = 0;
let hits = 0;
const sockets = new Set<unknown>();

beforeAll(async () => {
  server = http.createServer((request, response) => {
    hits += 1;
    sockets.add(request.socket);
    if (request.url === "/hop1") {
      response.writeHead(302, { Location: "/hop2" }).end();
      return;
    }
    if (request.url === "/hop2") {
      response.writeHead(301, { Location: "/calendar" }).end();
      return;
    }
    if (request.url === "/metadata") {
      response.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" }).end();
      return;
    }
    if (request.url === "/redirect") {
      // From an allowlisted IP to the same server by a name that isn't allowlisted: the second hop must be refused.
      response.writeHead(302, { Location: `http://localhost:${String(port)}/calendar` }).end();
      return;
    }
    if (request.url === "/echo") {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const body = Buffer.concat(chunks);
        response.writeHead(201, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            method: request.method,
            length: request.headers["content-length"],
            chunked: request.headers["transfer-encoding"] === "chunked",
            body: body.toString("hex"),
          }),
        );
      });
      return;
    }
    if (request.url === "/gzip-stall" || request.url === "/gzip-drop") {
      // Half a gzip body, then a stall, or a connection dropped mid-way (#1339).
      const zipped = gzipSync("BEGIN:VCALENDAR\r\n".repeat(2000));
      response.writeHead(200, { "Content-Encoding": "gzip", "Content-Type": "text/calendar" });
      response.write(zipped.subarray(0, Math.floor(zipped.length / 2)));
      if (request.url === "/gzip-drop") setTimeout(() => request.socket.destroy(), 50);
      return;
    }
    if (request.url === "/gzip") {
      response.writeHead(200, { "Content-Encoding": "gzip", "Content-Type": "text/calendar" });
      response.end(gzipSync("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"));
      return;
    }
    response
      .writeHead(200, { "Content-Type": "text/calendar" })
      .end("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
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

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.20",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fd12:3456::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "64:ff9b::a00:1",
    "64:ff9b::808:808",
    "64:ff9b:1::1",
    "::a00:1",
    "::808:808",
    "not an address",
  ])("blocks %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(["17.253.144.10", "8.8.8.8", "172.32.0.1", "2a01:b740::1", "::ffff:17.253.144.10"])(
    "lets %s through",
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );
});

describe("allowedPrivateHosts", () => {
  it("reads APP_ALLOW_PRIVATE_FETCH's list", () => {
    expect(allowedPrivateHosts(" nextcloud.home.lan , 192.168.1.20,,")).toEqual([
      "nextcloud.home.lan",
      "192.168.1.20",
    ]);
    expect(allowedPrivateHosts(undefined)).toEqual([]);
  });
});

describe("createGuardedFetch", () => {
  it("refuses a private address before connecting, by IP and by name", async () => {
    const guarded = createGuardedFetch();
    hits = 0;
    await expect(guarded(`http://127.0.0.1:${String(port)}/calendar`)).rejects.toBeInstanceOf(
      BlockedAddressError,
    );
    await expect(guarded(`http://localhost:${String(port)}/calendar`)).rejects.toBeInstanceOf(
      BlockedAddressError,
    );
    expect(hits).toBe(0);
  });

  it("fetches from an allowlisted host, and decodes gzip", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    const plain = await guarded(`http://127.0.0.1:${String(port)}/calendar`);
    expect(plain.status).toBe(200);
    expect(await plain.text()).toContain("BEGIN:VCALENDAR");
    const zipped = await guarded(`http://127.0.0.1:${String(port)}/gzip`);
    expect(zipped.headers.get("content-encoding")).toBeNull();
    expect(await zipped.text()).toContain("BEGIN:VCALENDAR");
  });

  // A gzip body that stalled or dropped mid-way never ended: the reader waited forever, and two such recipe links
  // blocked every import until a restart (#1339).
  it("errors a gzip body that stalls past the caller's signal, or whose connection drops", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    const stalled = await guarded(`http://127.0.0.1:${String(port)}/gzip-stall`, {
      signal: AbortSignal.timeout(300),
    });
    await expect(stalled.arrayBuffer()).rejects.toThrow();
    const dropped = await guarded(`http://127.0.0.1:${String(port)}/gzip-drop`);
    await expect(dropped.arrayBuffer()).rejects.toThrow();
  });

  it("checks every redirect: an allowed host can't send it to one that isn't", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    await expect(guarded(`http://127.0.0.1:${String(port)}/redirect`)).rejects.toBeInstanceOf(
      BlockedAddressError,
    );
  });

  // A push is a POST of encrypted bytes to an address a browser chose: it must pass the same check, with a length.
  it("POSTs bytes with their length, and returns a POST's redirect unfollowed", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    const sent = await guarded(`http://127.0.0.1:${String(port)}/echo`, {
      method: "POST",
      body: Uint8Array.of(1, 2, 255),
    });
    expect(sent.status).toBe(201);
    expect(await sent.json()).toEqual({
      method: "POST",
      length: "3",
      chunked: false,
      body: "0102ff",
    });
    const before = hits;
    const moved = await guarded(`http://127.0.0.1:${String(port)}/hop1`, {
      method: "POST",
      body: "x",
    });
    expect(moved.status).toBe(302);
    expect(hits).toBe(before + 1);
    await expect(
      createGuardedFetch()(`http://127.0.0.1:${String(port)}/echo`, { method: "POST", body: "x" }),
    ).rejects.toBeInstanceOf(BlockedAddressError);
  });

  // A list sync's saved writes on a hosted instance (#1759): each method is checked as a GET is, its redirect unfollowed.
  it("sends PUT, PATCH, and DELETE through the same check, and refuses other methods", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const sent = await guarded(`http://127.0.0.1:${String(port)}/echo`, { method, body: "{}" });
      expect(await sent.json()).toMatchObject({ method, length: "2" });
      const moved = await guarded(`http://127.0.0.1:${String(port)}/hop1`, { method });
      expect(moved.status).toBe(302);
      await expect(
        createGuardedFetch()(`http://127.0.0.1:${String(port)}/echo`, { method }),
      ).rejects.toBeInstanceOf(BlockedAddressError);
    }
    await expect(
      guarded(`http://127.0.0.1:${String(port)}/echo`, { method: "TRACE" }),
    ).rejects.toBeInstanceOf(TypeError);
  });

  // A caller sending a token keeps it from another host: "error" rejects a redirect, "manual" hands it back.
  it("rejects a redirect with redirect: error, and returns it unfollowed with redirect: manual", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    const before = hits;
    await expect(
      guarded(`http://127.0.0.1:${String(port)}/hop1`, { redirect: "error" }),
    ).rejects.toBeInstanceOf(TypeError);
    const manual = await guarded(`http://127.0.0.1:${String(port)}/hop1`, { redirect: "manual" });
    expect(manual.status).toBe(302);
    expect(manual.headers.get("location")).toBe("/hop2");
    expect(hits).toBe(before + 2);
  });

  // Immich's upload is a form: encoded as fetch would encode it, with its boundary, and sent with a length.
  it("sends a form as fetch would encode it, with its content type", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    const form = new FormData();
    form.append("note", "hello");
    const sent = await guarded(`http://127.0.0.1:${String(port)}/echo`, {
      method: "POST",
      body: form,
    });
    const echoed = (await sent.json()) as { length: string; body: string };
    expect(Buffer.from(echoed.body, "hex").toString()).toContain('name="note"');
    expect(Number(echoed.length)).toBeGreaterThan(0);
  });

  it("refuses schemes other than http and https", async () => {
    await expect(createGuardedFetch()("file:///etc/passwd")).rejects.toBeInstanceOf(TypeError);
  });

  it("keeps the final address after a 302 then a 301, and says it was redirected", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    const response = await guarded(`http://127.0.0.1:${String(port)}/hop1`);
    expect(response.url).toBe(`http://127.0.0.1:${String(port)}/calendar`);
    expect(response.redirected).toBe(true);
    const direct = await guarded(`http://127.0.0.1:${String(port)}/calendar`);
    expect(direct.redirected).toBe(false);
    await direct.text();
    await response.text();
  });

  // A pooled socket skips the DNS lookup, where the address check runs; so every request has a connection of its own.
  it("opens a new connection for every request, never the global agent's pool", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    sockets.clear();
    for (let n = 0; n < 3; n += 1) {
      await (await guarded(`http://127.0.0.1:${String(port)}/calendar`)).text();
    }
    expect(sockets.size).toBe(3);
  });

  it("refuses a redirect to the cloud metadata address", async () => {
    const guarded = createGuardedFetch({ allowHosts: ["127.0.0.1"] });
    await expect(guarded(`http://127.0.0.1:${String(port)}/metadata`)).rejects.toBeInstanceOf(
      BlockedAddressError,
    );
  });
});
