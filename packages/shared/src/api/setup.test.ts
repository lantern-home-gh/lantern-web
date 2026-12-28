// setup.test.ts: the setup request schema fills in defaults, decodes dates, and refuses what the server must never
// see: bad PINs, multi-character avatars, unknown colours and roles, and too many members.

import { describe, expect, it } from "vitest";
import { Temporal } from "../temporal";
import { isSingleEmoji } from "./members";
import { setupRequestSchema } from "./setup";

const valid = {
  token: "t",
  household: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
  admin: {
    name: "Jo",
    color: "coral",
    email: "jo@example.com",
    password: "long enough",
    pin: "1234",
  },
};

describe("setupRequestSchema", () => {
  it("applies the household defaults and an empty member list", () => {
    const parsed = setupRequestSchema.parse(valid);

    expect(parsed.household).toEqual({
      name: "The Does",
      timezone: "Europe/London",
      locale: "en-GB",
      timeFormat: "h12",
      weekStart: 0,
      units: "metric",
    });
    expect(parsed.members).toEqual([]);
  });

  it("decodes birthdays to plain dates", () => {
    const parsed = setupRequestSchema.parse({
      ...valid,
      members: [{ name: "Sam", color: "mint", role: "child", birthday: "2018-02-28" }],
    });

    expect(parsed.members[0]?.birthday).toBeInstanceOf(Temporal.PlainDate);
    expect(parsed.members[0]?.birthday?.toString()).toBe("2018-02-28");
  });

  it("refuses a PIN that isn't 4 to 6 digits", () => {
    for (const pin of ["123", "1234567", "12a4", ""]) {
      expect(
        setupRequestSchema.safeParse({ ...valid, admin: { ...valid.admin, pin } }).success,
      ).toBe(false);
    }
  });

  it("refuses unknown colours and roles, and more than 20 members", () => {
    expect(
      setupRequestSchema.safeParse({ ...valid, admin: { ...valid.admin, color: "red" } }).success,
    ).toBe(false);
    expect(
      setupRequestSchema.safeParse({
        ...valid,
        members: [{ name: "Sam", color: "mint", role: "owner" }],
      }).success,
    ).toBe(false);
    const members = Array.from({ length: 21 }, () => ({ name: "M", color: "mint", role: "child" }));
    expect(setupRequestSchema.safeParse({ ...valid, members }).success).toBe(false);
  });
});

describe("isSingleEmoji", () => {
  it("accepts one emoji, including multi-code-point ones", () => {
    for (const emoji of ["🙂", "🧑‍🚀", "👍🏽", "🇬🇧"]) expect(isSingleEmoji(emoji), emoji).toBe(true);
  });

  it("refuses letters, several emoji, and the empty string", () => {
    for (const text of ["a", "ab", "🙂🙂", "", "1"]) expect(isSingleEmoji(text), text).toBe(false);
  });
});
