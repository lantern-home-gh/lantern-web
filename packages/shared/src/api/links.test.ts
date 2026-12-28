// links.test.ts: reading an invitation's code as the browser does before linking: what it holds, an older code
// without the household's name, and anything else refused.

import { describe, expect, it } from "vitest";
import { LINK_CODE_PREFIX, readLinkCode } from "./links";

const INVITATION = "0190f3a0-0000-7000-8000-0000000000aa";

/**
 * A code as the server makes one: base64url JSON after the prefix, without padding.
 *
 * @param payload - What it holds.
 * @returns The code.
 */
const codeOf = (payload: object): string => {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `${LINK_CODE_PREFIX}${base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
};

describe("readLinkCode", () => {
  it("LNK-2: reads the household's address and name, the invitation, and its secret", () => {
    const code = codeOf({
      a: "https://lantern.example.com",
      n: "Müller ☀",
      i: INVITATION,
      s: "s3cret",
    });
    expect(readLinkCode(`  ${code}\n`)).toEqual({
      a: "https://lantern.example.com",
      n: "Müller ☀",
      i: INVITATION,
      s: "s3cret",
    });
  });

  it("LNK-2: reads a code made before it carried the name", () => {
    expect(readLinkCode(codeOf({ a: "http://b.local", i: INVITATION, s: "x" }))?.n).toBeUndefined();
  });

  it("LNK-2: refuses anything that isn't a code", () => {
    expect(readLinkCode("hello")).toBeNull();
    expect(readLinkCode(`${LINK_CODE_PREFIX}not base64 at all!`)).toBeNull();
    expect(readLinkCode(codeOf({ a: "ftp://b.local", i: INVITATION, s: "x" }))).toBeNull();
  });
});
