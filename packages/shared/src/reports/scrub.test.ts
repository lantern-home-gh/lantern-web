// scrub.test.ts: error messages that hold household text come out with the text gone and the code's own words kept.

import { describe, expect, it } from "vitest";
import { MAX_REPORT_MESSAGE, scrubMessage } from "./scrub";

describe("scrubMessage", () => {
  it("TEL-2: takes out quoted text in every kind of quote", () => {
    expect(scrubMessage(`Cannot add "Grandma's birthday" to 'Smith family'`)).toBe(
      "Cannot add <text> to <text>",
    );
    expect(scrubMessage("Unknown list `Weekly shop` and “Costco run”, ‘Dad’s list’")).toBe(
      "Unknown list <text> and <text>, <text>",
    );
    // An apostrophe inside a word isn't a quote, and doesn't end one.
    expect(scrubMessage("Can't read the list")).toBe("Can't read the list");
    expect(scrubMessage("Cannot read 'Grandma's list'")).toBe("Cannot read <text>");
  });

  it("TEL-2: takes out email addresses, ids, and numbers, amounts and dates too", () => {
    expect(scrubMessage("No login for alex.rivera+lantern@example.co.uk")).toBe(
      "No login for <email>",
    );
    expect(scrubMessage("Recipe 0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a not found")).toBe(
      "Recipe <n> not found",
    );
    expect(scrubMessage("Amount 1,234.56 over limit by 42 on 2026-11-18 at 10:30")).toBe(
      "Amount <n> over limit by <n> on <n> at <n>",
    );
    expect(scrubMessage("Token abc123XYZ and 0x1f rejected")).toBe("Token <n> and <n> rejected");
  });

  it("TEL-2: keeps the code's words, and squeezes the space", () => {
    expect(scrubMessage("  Cannot read properties of undefined\n  (reading 'title')  ")).toBe(
      "Cannot read properties of undefined (reading <text>)",
    );
  });

  it("TEL-2: cuts a long message at 200 characters with an ellipsis", () => {
    const long = scrubMessage(`Failed: ${"word ".repeat(80)}`);
    expect(long).toHaveLength(MAX_REPORT_MESSAGE);
    expect(long.endsWith("…")).toBe(true);
  });

  // The report schema checks a message is scrubbed by scrubbing it again.
  it("TEL-2: gives the same message when scrubbed again", () => {
    for (const message of [
      `Cannot add "Grandma's birthday" for sam@example.com, 3 times`,
      `Unexpected token ' in JSON at position 12`,
      `Failed: ${"Groceries ".repeat(40)}`,
    ]) {
      const once = scrubMessage(message);
      expect(scrubMessage(once)).toBe(once);
    }
  });
});
