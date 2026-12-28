// route.int.test.ts: GET and POST /api/v1/backups: signed-in admins only (401 without a session, 403 for an adult, a
// child, and a display, even with an admin's PIN); GET lists the data directory's backups newest first, ignoring partial dumps and other files.

// POST queues one backup-now job and answers 202.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb } from "@app/core";
import { backupsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { call, seedHousehold, type Seed } from "../members/test-support";

const queued: string[] = [];

vi.mock("@/server/principal", () => import("../members/test-support"));
vi.mock("@/server/jobs", () => ({
  enqueue: (queue: string) => {
    queued.push(queue);
    return Promise.resolve("job-1");
  },
}));

let seed: Seed;
let dataDir = "";

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "data-"));
  process.env.APP_DATA_DIR = dataDir;
  await mkdir(path.join(dataDir, "backups"));
  for (const name of [
    "lantern-2031-07-10T02-00-00Z.dump",
    "pre-migrate-20310711T120000Z.dump",
    "lantern-2031-07-12T02-00-00Z.dump.partial",
    "README",
  ]) {
    await writeFile(path.join(dataDir, "backups", name), "x");
  }
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

describe("/api/v1/backups", () => {
  it("is for admins only", async () => {
    expect((await call(GET, "GET", "/api/v1/backups")).status).toBe(401);
    // #1757: an admin's PIN at the wall doesn't open the household's data in bulk.
    for (const principal of [seed.adult, seed.child, seed.display, seed.elevatedAdmin]) {
      expect((await call(GET, "GET", "/api/v1/backups", { principal })).status).toBe(403);
      expect((await call(POST, "POST", "/api/v1/backups", { principal })).status).toBe(403);
    }
    expect(queued).toEqual([]);
  });

  it("lists the backups newest first, and nothing else", async () => {
    const response = await call(GET, "GET", "/api/v1/backups", { principal: seed.admin });
    expect(response.status).toBe(200);
    expect(
      backupsResponseSchema
        .parse(await response.json())
        .map((backup) => [backup.name, backup.kind]),
    ).toEqual([
      ["pre-migrate-20310711T120000Z.dump", "pre-migrate"],
      ["lantern-2031-07-10T02-00-00Z.dump", "backup"],
    ]);
  });

  it("queues a backup for the worker", async () => {
    const response = await call(POST, "POST", "/api/v1/backups", { principal: seed.admin });
    expect(response.status).toBe(202);
    expect(queued).toEqual(["backup-now"]);
  });
});
