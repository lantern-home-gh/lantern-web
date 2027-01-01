// route.int.test.ts: GET /api/v1/storage: for admins only, the usage of the data directory set for the test under the
// household's default threshold, and on a hosted household the limit on uploaded photos in place of the disk.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb } from "@app/core";
import { storageUsageSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedHousehold, type Seed } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;
let dataDir = "";

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "data-"));
  process.env.APP_DATA_DIR = dataDir;
  await mkdir(path.join(dataDir, "backups"));
  await writeFile(path.join(dataDir, "backups", "lantern-2031-07-10T02-00-00Z.dump"), "backup");
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

describe("/api/v1/storage", () => {
  it("PHO-6: is for admins only", async () => {
    expect((await call(GET, "GET", "/api/v1/storage")).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/storage", { principal })).status).toBe(403);
    }
  });

  it("PHO-6: answers the usage and the threshold", async () => {
    const response = await call(GET, "GET", "/api/v1/storage", { principal: seed.admin });
    expect(response.status).toBe(200);
    const usage = storageUsageSchema.parse(await response.json());
    expect(usage).toMatchObject({
      photos: [],
      backups: { count: 1, bytes: 6 },
      warningPercent: 90,
    });
    expect(usage.disk?.totalBytes).toBeGreaterThan(0);
    expect(usage.warning).toBe((usage.disk?.usedPercent ?? 0) >= 90);
    expect(usage.limit).toBeUndefined();
  });

  // An admin of either plan is sent here by a refused upload, the free one included.
  it.each(["free", "full"])(
    "HOST-1: answers the limit, and no disk, on the %s plan",
    async (plan) => {
      vi.stubEnv("APP_PLAN", plan);
      try {
        expect((await call(GET, "GET", "/api/v1/storage", { principal: seed.adult })).status).toBe(
          403,
        );
        const response = await call(GET, "GET", "/api/v1/storage", { principal: seed.admin });
        expect(response.status).toBe(200);
        const usage = storageUsageSchema.parse(await response.json());
        expect(usage.disk).toBeNull();
        expect(usage.limit).toMatchObject({ totalBytes: 1_000_000_000, usedBytes: 0 });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
