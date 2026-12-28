// route.int.test.ts: GET /api/v1/backups/:name: an admin downloads a listed backup as an attachment, audited; anyone
// else is refused, and a name that isn't a listed backup, a path outside the folder included, is a 404.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const NAME = "lantern-2031-07-10T02-00-00Z.dump";
let seed: Seed;
let dataDir = "";

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "data-"));
  process.env.APP_DATA_DIR = dataDir;
  await mkdir(path.join(dataDir, "backups"));
  await writeFile(path.join(dataDir, "backups", NAME), "PGDMP the dump");
  await writeFile(path.join(dataDir, "secret.txt"), "not a backup");
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

/**
 * Asks for a backup by name.
 *
 * @param name - The name in the path.
 * @param principal - Who asks.
 * @returns The answer.
 */
function download(name: string, principal?: Seed["admin"]): Promise<Response> {
  return call(GET, "GET", `/api/v1/backups/${encodeURIComponent(name)}`, {
    params: { name },
    principal,
  });
}

describe("GET /api/v1/backups/:name", () => {
  it("HOST-2: hands an admin the backup as an attachment, and audits it", async () => {
    const response = await download(NAME, seed.admin);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="${NAME}"`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("PGDMP the dump");
    const audit = await getDb().auditLog.findFirst({ where: { action: "backup.download" } });
    expect(audit?.entityId).toBe(NAME);
  });

  it("refuses everyone but an admin", async () => {
    expect((await download(NAME)).status).toBe(401);
    // #1757: an admin's PIN at the wall doesn't open the household's data in bulk.
    for (const principal of [seed.adult, seed.child, seed.display, seed.elevatedAdmin]) {
      expect((await download(NAME, principal)).status).toBe(403);
    }
  });

  // A name is only ever one the backups folder lists, so no path reaches another file.
  it("answers 404 for a name that isn't a listed backup", async () => {
    for (const name of ["lantern-2031-01-01T00-00-00Z.dump", "../secret.txt", "secret.txt"]) {
      expect((await download(name, seed.admin)).status, name).toBe(404);
    }
  });
});
