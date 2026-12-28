// healthcheck.test.ts: docker/healthcheck.mjs, run as Docker runs it, with fetch stood in for, so the address it asks
// can be read whatever listens on this machine's ports.

// An empty APP_PORT, which an `APP_PORT=` line in .env gives the container, means 3000 as it does to the entrypoint,
// not http://127.0.0.1:/healthz (#1383).

import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const HEALTHCHECK = fileURLToPath(new URL("../docker/healthcheck.mjs", import.meta.url));

// Loaded before the check: prints each address asked, and answers as a healthy server does.
const FETCH_STUB = `globalThis.fetch = async (url) => {
  console.log(String(url));
  return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
};
`;

/**
 * Runs the health check with the given APP_PORT under whatever runs the tests, Bun or Node, with fetch stubbed.
 *
 * @param port - APP_PORT, or undefined to leave it unset.
 * @returns The exit status and the addresses it asked, one per line.
 */
function check(port: string | undefined): { status: number | null; asked: string } {
  const stub = join(mkdtempSync(join(tmpdir(), "healthcheck-")), "fetch-stub.mjs");
  writeFileSync(stub, FETCH_STUB);
  const env = { ...process.env };
  delete env.APP_PORT;
  if (port !== undefined) env.APP_PORT = port;
  const preload =
    process.versions.bun === undefined
      ? ["--import", pathToFileURL(stub).href]
      : ["--preload", stub];
  const result = spawnSync(process.execPath, [...preload, HEALTHCHECK], { encoding: "utf8", env });
  return { status: result.status, asked: result.stdout.trim() };
}

describe("docker/healthcheck.mjs", () => {
  it("asks port 3000 when APP_PORT is unset or empty, as the entrypoint serves it", () => {
    expect(check(undefined)).toEqual({ status: 0, asked: "http://127.0.0.1:3000/healthz" });
    expect(check("")).toEqual({ status: 0, asked: "http://127.0.0.1:3000/healthz" });
  });

  it("asks the port APP_PORT names", () => {
    expect(check("8080")).toEqual({ status: 0, asked: "http://127.0.0.1:8080/healthz" });
  });
});
