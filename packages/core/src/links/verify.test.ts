// verify.test.ts: what a signed route refuses before reading anything: a link id that isn't a UUID, and a body that
// isn't JSON or doesn't fit the route's schema.

import * as z from "zod";
import { describe, expect, it } from "vitest";
import type { Db } from "../db";
import { LINK_HEADERS } from "./signing";
import { parseLinkedBody, verifyLinkRequest } from "./verify";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("verifyLinkRequest", () => {
  // #1377: such an id reached the `uuid` column's lookup and failed there as a 500.
  it("LNK-2: refuses a link id that isn't a UUID as unsigned, without looking it up", async () => {
    let looked = false;
    const keyFor = () => {
      looked = true;
      return Promise.resolve(null);
    };
    for (const malformed of ["-".repeat(36), "a".repeat(36), "not-a-link"]) {
      await expect(
        verifyLinkRequest(
          {} as Db,
          {
            method: "POST",
            path: "/api/v1/links/ping",
            headers: new Headers({ [LINK_HEADERS.link]: malformed }),
            body: bytes("{}"),
          },
          keyFor,
        ),
      ).rejects.toMatchObject({ code: "link_unsigned" });
    }
    expect(looked).toBe(false);
  });
});

describe("parseLinkedBody", () => {
  const schema = z.object({ albumId: z.uuid() });

  it("LNK-2: reads a body that fits the schema", () => {
    const albumId = "0190f3a0-0000-7000-8000-00000000a100";
    expect(parseLinkedBody(bytes(JSON.stringify({ albumId })), schema)).toEqual({ albumId });
  });

  // #1377: a ZodError or SyntaxError escaped to the wrapper as a 500.
  it("LNK-2: refuses a body that isn't JSON, or doesn't fit, as invalid_push", () => {
    for (const body of ["{not json", '{"albumId":"nope"}', "[]"]) {
      expect(() => parseLinkedBody(bytes(body), schema)).toThrow(
        expect.objectContaining({ name: "ValidationFailedError", code: "invalid_push" }),
      );
    }
  });
});
