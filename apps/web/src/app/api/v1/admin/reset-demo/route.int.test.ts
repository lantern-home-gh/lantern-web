// route.int.test.ts: POST /api/v1/admin/reset-demo: in production it doesn't exist (404, even for an admin, and nothing
// is queued).

// Elsewhere it needs a session (401) and an admin (403 for an adult, a child, a display), and an admin's request queues
// one reset-demo job naming who asked and answers 202.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { RESET_DEMO_QUEUE, getDb } from "@app/core";
import { nowInstant, resetDemoResponseSchema } from "@app/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bucketEnv } from "../../../../../../../../packages/core/src/files/test-support";
import { serveFakeS3 } from "../../../../../../../../packages/core/src/integrations/s3/test-support";
import { POST } from "./route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

const queued: { queue: string; data: object }[] = [];

vi.mock("@/server/principal", () => import("../../members/test-support"));
vi.mock("@/server/jobs", () => ({
  enqueue: (queue: string, data: object) => {
    queued.push({ queue, data });
    return Promise.resolve("job-1");
  },
}));

const original = process.env.APP_ENV;
let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterEach(() => {
  if (original === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = original;
  queued.length = 0;
});

afterAll(async () => {
  await getDb().$disconnect();
});

const path = "/api/v1/admin/reset-demo";

describe("POST /api/v1/admin/reset-demo", () => {
  it("doesn't exist in production, for anyone", async () => {
    process.env.APP_ENV = "prod";
    expect((await call(POST, "POST", path, { principal: seed.admin })).status).toBe(404);
    expect((await call(POST, "POST", path)).status).toBe(401);
    expect(queued).toEqual([]);
  });

  it("needs a session and an admin elsewhere", async () => {
    process.env.APP_ENV = "dev";
    expect((await call(POST, "POST", path)).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await call(POST, "POST", path, { principal })).status).toBe(403);
    }
    expect(queued).toEqual([]);
  });

  it("queues one reset for an admin, naming who asked", async () => {
    process.env.APP_ENV = "local";
    const response = await call(POST, "POST", path, { principal: seed.admin });
    expect(response.status).toBe(202);
    expect(resetDemoResponseSchema.parse(await response.json())).toEqual({ queued: true });
    expect(queued).toEqual([
      {
        queue: RESET_DEMO_QUEUE,
        data: { requestedBy: { userId: "user-jo", memberId: seed.ids.admin } },
      },
    ]);
  });

  it("PHO-2: says why, and queues nothing, when the storage bucket is another household's", async () => {
    process.env.APP_ENV = "local";
    const fake = await serveFakeS3();
    for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
    try {
      fake.objects.set("home/lantern-household", {
        bytes: new TextEncoder().encode("0190f3a0-1234-7abc-8def-0123456789ab"),
        contentType: "text/plain",
        lastModified: nowInstant(),
      });
      const refused = await call(POST, "POST", path, { principal: seed.admin });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ code: "bucket_other_household" });
      expect(queued).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
      await fake.close();
    }
  });
});
