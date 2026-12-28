// authentication.test.ts: judging a message's From by its provider's Authentication-Results, with headers shaped as
// Gmail, Fastmail, and a forger write them.

import { describe, expect, it } from "vitest";
import { parseAuthenticationResults, senderVerdict } from "./authentication";

const GMAIL = `mx.google.com;
       dkim=pass header.i=@example.com header.s=sel header.b=AbC;
       spf=pass (google.com: domain of sam@example.com designates 198.51.100.7 as permitted sender; ok) smtp.mailfrom=sam@example.com;
       dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=example.com`;

describe("parseAuthenticationResults", () => {
  it("EML-2: reads each method, result, and property, leaving out the authserv-id and comments", () => {
    const results = parseAuthenticationResults(GMAIL);
    expect(results.map(({ method, result }) => [method, result])).toEqual([
      ["dkim", "pass"],
      ["spf", "pass"],
      ["dmarc", "pass"],
    ]);
    expect(results[1]?.props.get("smtp.mailfrom")).toBe("sam@example.com");
    expect(results[2]?.props.get("header.from")).toBe("example.com");
  });

  it("EML-2: reads none for a provider that checked nothing", () => {
    expect(parseAuthenticationResults("mx.example.net 1; none")).toEqual([]);
  });
});

describe("senderVerdict", () => {
  it("EML-2: verifies a From whose DMARC passed", () => {
    expect(senderVerdict([GMAIL], "sam@example.com")).toBe("verified");
  });

  // The provider prepends its own header; anything below came with the message and is the forger's to write.
  it("EML-2: judges by the topmost header alone", () => {
    const forged = "mx.example.net; dmarc=fail (p=REJECT) header.from=example.com";
    expect(senderVerdict([forged, GMAIL], "sam@example.com")).toBe("unverified");
  });

  it("EML-2: refuses a failed DMARC even beside a passing signature for another domain", () => {
    const header =
      "mx.example.net; dkim=pass header.d=attacker.example; dmarc=fail header.from=example.com";
    expect(senderVerdict([header], "sam@example.com")).toBe("unverified");
  });

  it("EML-2: without DMARC, verifies a DKIM signature or SPF check for the From's domain or one under it", () => {
    expect(senderVerdict(["mx; dkim=pass header.d=example.com"], "sam@example.com")).toBe(
      "verified",
    );
    expect(senderVerdict(["mx; dkim=pass header.d=mail.example.com"], "sam@example.com")).toBe(
      "verified",
    );
    expect(senderVerdict(["mx; spf=pass smtp.mailfrom=example.com"], "sam@mail.example.com")).toBe(
      "verified",
    );
  });

  it("EML-2: without DMARC, refuses a passing signature or SPF check for another domain", () => {
    const header =
      "mx; dkim=pass header.d=attacker.example; spf=pass smtp.mailfrom=x@attacker.example; dmarc=none";
    expect(senderVerdict([header], "sam@example.com")).toBe("unverified");
    // Under another domain's name is not under its domain: notexample.com isn't example.com's.
    expect(senderVerdict(["mx; dkim=pass header.d=notexample.com"], "sam@example.com")).toBe(
      "unverified",
    );
  });

  it("EML-2: refuses a From when the provider checked and nothing passed", () => {
    expect(senderVerdict(["mx.example.net; none"], "sam@example.com")).toBe("unverified");
  });

  it("EML-2: ignores a DMARC result for another From", () => {
    const header = "mx; dmarc=pass header.from=attacker.example";
    expect(senderVerdict([header], "sam@example.com")).toBe("unverified");
  });

  it("EML-2: leaves a message unchecked when the provider adds no header", () => {
    expect(senderVerdict([], "sam@example.com")).toBe("unchecked");
  });
});
