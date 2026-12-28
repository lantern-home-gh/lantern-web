// temporal.test.ts: the wire formats of instants and calendar dates (what they accept and reject, and round trips),
// and nowInstant's precision.

import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { Temporal, instantSchema, nowInstant, plainDateSchema } from "./temporal";

describe("instantSchema", () => {
  it("decodes an ISO 8601 string in UTC to a Temporal.Instant, at any precision", () => {
    expect(instantSchema.parse("2026-10-16T09:00:00Z").epochMilliseconds).toBe(
      Temporal.Instant.from("2026-10-16T09:00:00Z").epochMilliseconds,
    );
    expect(instantSchema.parse("2026-10-16T09:00:00.123456789Z").toString()).toBe(
      "2026-10-16T09:00:00.123456789Z",
    );
  });

  it("encodes an instant as the same string form", () => {
    const instant = Temporal.Instant.from("2026-03-29T01:30:00Z");
    expect(z.encode(instantSchema, instant)).toBe("2026-03-29T01:30:00Z");
    expect(JSON.stringify({ at: instant })).toBe('{"at":"2026-03-29T01:30:00Z"}');
  });

  // An offset-less string has no meaning without a zone, and an offset invites clients to send local time by
  // mistake; both are rejected so every client sends UTC.
  it.each([
    "2026-10-16T09:00:00",
    "2026-10-16T09:00:00+02:00",
    "2026-10-16",
    "yesterday",
    1760000000,
  ])("rejects %j", (value) => {
    expect(instantSchema.safeParse(value).success).toBe(false);
  });
});

describe("plainDateSchema", () => {
  it("decodes YYYY-MM-DD to a Temporal.PlainDate and encodes it back", () => {
    const date = plainDateSchema.parse("2024-02-29");
    expect(date).toBeInstanceOf(Temporal.PlainDate);
    expect(date.toString()).toBe("2024-02-29");
    expect(z.encode(plainDateSchema, date)).toBe("2024-02-29");
  });

  it.each(["2026-02-30", "2023-02-29", "2026-13-01", "2026-10-16T00:00:00Z", "16/10/2026"])(
    "rejects %j",
    (value) => {
      const result = plainDateSchema.safeParse(value);
      expect(result.success).toBe(false);
    },
  );
});

describe("nowInstant", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Bun's Temporal.Now.instant() has nanoseconds, which storage drops, so a write answering with its own now would
  // disagree with the next read (#322).
  it("floors the clock to the millisecond", () => {
    vi.spyOn(Temporal.Now, "instant").mockReturnValue(
      Temporal.Instant.fromEpochNanoseconds(1_760_000_000_123_456_789n),
    );
    expect(nowInstant().epochNanoseconds).toBe(1_760_000_000_123_000_000n);
  });

  it("has nothing below the millisecond on this runtime's own clock", () => {
    expect(nowInstant().epochNanoseconds % 1_000_000n).toBe(0n);
  });
});
