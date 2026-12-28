// ids.test.ts: browser UUIDv7s are valid version-7 UUIDs that sort by the time they were made.

import { describe, expect, it } from "vitest";
import * as z from "zod";
import { newUuidv7 } from "./ids";

describe("newUuidv7", () => {
  it("makes version-7 UUIDs that sort in order", async () => {
    const first = newUuidv7();
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
    const second = newUuidv7();
    expect(z.uuid({ version: "v7" }).safeParse(first).success).toBe(true);
    expect(first < second).toBe(true);
  });
});
