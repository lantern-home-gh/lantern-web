// sweep-bucket.int.test.ts: the sweep-bucket job as the worker registers it, daily and for the free plan too, whose
// avatars and recipe photos are in the bucket like anyone's.

import { getDb } from "@app/core";
import type { Logger } from "@app/core";
import { afterAll, expect, it, vi } from "vitest";
import { jobs } from "./index";
import { sweepBucketJob } from "./sweep-bucket";

afterAll(async () => {
  await getDb().$disconnect();
});

it("PHO-2: runs once a day on every plan, and does nothing without a bucket", async () => {
  expect(jobs).toContain(sweepBucketJob);
  expect(sweepBucketJob).toMatchObject({ cron: "10 4 * * *" });
  expect(sweepBucketJob.plan).toBeUndefined();
  const info = vi.fn();
  await sweepBucketJob.run({}, { info } as unknown as Logger);
  expect(info).not.toHaveBeenCalled();
});
