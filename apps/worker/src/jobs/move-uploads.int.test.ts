// move-uploads.int.test.ts: the move-uploads job as the worker registers it, which a household on the free plan needs
// too: its avatars and recipe photos go in the bucket like anyone's.

import { getDb } from "@app/core";
import { afterAll, expect, it, vi } from "vitest";
import type { Logger } from "@app/core";
import { jobs } from "./index";
import { moveUploadsJob } from "./move-uploads";

afterAll(async () => {
  vi.unstubAllEnvs();
  await getDb().$disconnect();
});

it("PHO-2: runs every minute on every plan, and does nothing without a bucket", async () => {
  expect(jobs).toContain(moveUploadsJob);
  expect(moveUploadsJob).toMatchObject({ cron: "* * * * *" });
  expect(moveUploadsJob.plan).toBeUndefined();
  vi.stubEnv("APP_PLAN", "free");
  await moveUploadsJob.run({}, {} as Logger);
  expect(await getDb().bucketMove.count()).toBe(0);
});
