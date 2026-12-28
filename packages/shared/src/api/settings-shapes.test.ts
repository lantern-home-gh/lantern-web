// settings-shapes.test.ts: settings written as only the fields sent, nested ones too, and merged over the stored.

import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mergeSettings, writableObject } from "./settings-shapes";

const settings = z.object({
  points: z.boolean().default(true),
  night: z
    .object({ enabled: z.boolean().default(false), start: z.string().default("21:00") })
    .default({
      enabled: false,
      start: "21:00",
    }),
  members: z.array(z.string()).default([]),
});

// A field an older client left out was filled with its default, which then replaced the stored value (#1351).
describe("writableObject and mergeSettings", () => {
  it("keeps only what was sent, at every level", () => {
    const write = writableObject(settings);
    expect(write.parse({})).toEqual({});
    expect(write.parse({ night: { start: "22:00" } })).toEqual({ night: { start: "22:00" } });
    expect(write.safeParse({ points: "yes" }).success).toBe(false);
  });

  it("merges what was sent over the stored, objects field by field and lists whole, keeping other keys", () => {
    const stored = {
      points: false,
      night: { enabled: true, start: "21:00" },
      members: ["a", "b"],
      newer: "kept",
    };
    expect(mergeSettings(stored, { night: { start: "22:30" }, members: ["c"] })).toEqual({
      points: false,
      night: { enabled: true, start: "22:30" },
      members: ["c"],
      newer: "kept",
    });
  });
});
