// backfill.int.test.ts: older photos' sizes read from their files at the worker's start, against a real database and
// data directory.

// Guards against the Storage page showing "0 bytes" for recipe photos stored before sizes were recorded (#605).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { writePhotoFiles } from "../files/photos";
import { brokenDataDir } from "../files/test-support";
import { backfillPhotoSizes } from "./backfill";

const db = getDb();
let env: Record<string, string> = {};

const ids = {
  old: "0190f3a0-0000-7000-8000-000000000701",
  sized: "0190f3a0-0000-7000-8000-000000000702",
  gone: "0190f3a0-0000-7000-8000-000000000703",
  failed: "0190f3a0-0000-7000-8000-000000000704",
  elsewhere: "0190f3a0-0000-7000-8000-000000000705",
};

// A photo row, its keys made from its id.
const photo = (id: string, bytes: number | null, status: "ready" | "failed" = "ready") =>
  db.photo.create({
    data: {
      id,
      source: id === ids.failed ? "immich" : "recipe",
      status,
      bytes,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
    },
  });

// Writes a photo's two renditions, of 30 and 7 bytes.
const files = (id: string) =>
  writePhotoFiles(
    id,
    [
      { key: mediaKey(id, "display", "webp"), bytes: new Uint8Array(30) },
      { key: mediaKey(id, "thumb", "webp"), bytes: new Uint8Array(7) },
    ],
    env,
  );

beforeAll(async () => {
  env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "photo-sizes-")) };
  await photo(ids.old, null);
  await files(ids.old);
  await photo(ids.sized, 5);
  await files(ids.sized);
  // Files gone, such as a data directory restored without photos/.
  await photo(ids.gone, null);
  // Failed to render: it has no files to size.
  await photo(ids.failed, null, "failed");
  // Immich has it, so what it takes isn't taken here.
  await photo(ids.elsewhere, null);
  await db.photo.update({
    where: { id: ids.elsewhere },
    data: { source: "immich", sourceRef: "asset", storage: "immich" },
  });
});

afterAll(async () => {
  await rm(env.APP_DATA_DIR ?? "", { recursive: true, force: true });
  await db.$disconnect();
});

describe("backfillPhotoSizes", () => {
  // A size of 0 is kept for good, so one is never written for a photo that only couldn't be read.
  it("PHO-6: records nothing while the files can't be read", async () => {
    await expect(backfillPhotoSizes(db, await brokenDataDir())).rejects.toThrow();
    expect(await db.photo.findUnique({ where: { id: ids.old } })).toHaveProperty("bytes", null);
  });

  it("PHO-6: records an older photo's size from its files, once", async () => {
    expect(await backfillPhotoSizes(db, env)).toBe(2);
    const rows = await db.photo.findMany({ select: { id: true, bytes: true } });
    expect(Object.fromEntries(rows.map((row) => [row.id, row.bytes]))).toEqual({
      [ids.old]: 37,
      // A size already recorded is kept.
      [ids.sized]: 5,
      // Files that aren't there take nothing, and aren't looked for again.
      [ids.gone]: 0,
      [ids.failed]: null,
      [ids.elsewhere]: null,
    });
    expect(await backfillPhotoSizes(db, env)).toBe(0);
  });
});
