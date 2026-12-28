// budget-merchants.test.ts: a merchant's proportions: when they hold, and the category a single-category bill takes.

import { describe, expect, it } from "vitest";
import { largestPart, proportionsProblem } from "./budget-merchants";

const KINDS: Record<string, string> = {
  groceries: "expense",
  shopping: "expense",
  salary: "income",
};
const kindOf = (id: string) => KINDS[id];

describe("proportionsProblem", () => {
  it("BUD-9: takes none, one category at 100%, or several of one kind adding up to 100%", () => {
    expect(proportionsProblem([], kindOf)).toBeNull();
    expect(proportionsProblem([{ categoryId: "groceries", share: 10_000 }], kindOf)).toBeNull();
    expect(
      proportionsProblem(
        [
          { categoryId: "groceries", share: 8000 },
          { categoryId: "shopping", share: 2000 },
        ],
        kindOf,
      ),
    ).toBeNull();
  });

  it("BUD-9: refuses a total other than 100%, a category twice, and income with spending", () => {
    expect(proportionsProblem([{ categoryId: "groceries", share: 9999 }], kindOf)).toBe(
      "shares_total",
    );
    expect(
      proportionsProblem(
        [
          { categoryId: "groceries", share: 5000 },
          { categoryId: "groceries", share: 5000 },
        ],
        kindOf,
      ),
    ).toBe("repeated_category");
    expect(
      proportionsProblem(
        [
          { categoryId: "groceries", share: 5000 },
          { categoryId: "salary", share: 5000 },
        ],
        kindOf,
      ),
    ).toBe("mixed_kinds");
  });
});

describe("largestPart", () => {
  it("BUD-9: is the largest proportion's category, the first of equals, or none", () => {
    expect(
      largestPart([
        { categoryId: "shopping", share: 2000 },
        { categoryId: "groceries", share: 8000 },
      ]),
    ).toBe("groceries");
    expect(
      largestPart([
        { categoryId: "shopping", share: 5000 },
        { categoryId: "groceries", share: 5000 },
      ]),
    ).toBe("shopping");
    expect(largestPart([])).toBeNull();
  });
});
