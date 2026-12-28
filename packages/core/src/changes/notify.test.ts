// notify.test.ts: the channel payload stays under Postgres's NOTIFY limit by dropping ids, never entities, and
// decoding rejects text that isn't a notice.

import { describe, expect, it } from "vitest";
import { MAX_PAYLOAD_BYTES, decodeChangeNotice, encodeChangeNotice } from "./notify";

describe("encodeChangeNotice", () => {
  it("keeps ids that fit, dedupes entities, and drops ids that don't fit", () => {
    expect(decodeChangeNotice(encodeChangeNotice(["member", "member"], ["a", "b"]))).toEqual({
      entities: ["member"],
      ids: ["a", "b"],
    });
    expect(decodeChangeNotice(encodeChangeNotice(["event"]))).toEqual({ entities: ["event"] });

    const many = Array.from(
      { length: 400 },
      (_, i) => `0199e000-0000-7000-8000-${String(i).padStart(12, "0")}`,
    );
    const text = encodeChangeNotice(["event", "calendar"], many);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    expect(decodeChangeNotice(text)).toEqual({ entities: ["event", "calendar"] });
  });
});

describe("decodeChangeNotice", () => {
  it("returns null for other payloads", () => {
    expect(decodeChangeNotice("hello")).toBeNull();
    expect(decodeChangeNotice("{}")).toBeNull();
    expect(decodeChangeNotice('{"entities":["unicorn"]}')).toBeNull();
  });
});
