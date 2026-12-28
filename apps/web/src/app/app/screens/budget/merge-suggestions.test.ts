// merge-suggestions.test.ts: the merchants offered as merges from their names alone, without archived ones or pairs
// marked not the same.

import { describe, expect, it } from "vitest";
import { suggestedMerges } from "./merge-suggestions";

const merchant = (id: string, name: string, archived = false) => ({ id, name, archived });

describe("suggestedMerges", () => {
  // #1830: "Costco Wholesale" and "Costco" look like one merchant; the more general name is kept.
  it("BUD-9: offers names that start alike, or share a first word of four letters or more, keeping the shorter", () => {
    const merges = suggestedMerges(
      [
        merchant("1", "Costco Wholesale"),
        merchant("2", "Costco"),
        merchant("3", "Tesco Express"),
        merchant("4", "Tesco Extra"),
        merchant("5", "Co-op"),
        merchant("6", "Corner Shop"),
      ],
      [],
    );
    expect(merges.map((each) => [each.keep.name, each.merge.name])).toEqual([
      ["Costco", "Costco Wholesale"],
      ["Tesco Extra", "Tesco Express"],
    ]);
  });

  it("BUD-9: leaves out archived merchants and pairs marked not the same", () => {
    const merges = suggestedMerges(
      [
        merchant("1", "Costco Wholesale"),
        merchant("2", "Costco"),
        merchant("3", "Costco Bath"),
        merchant("4", "Costco Extra", true),
      ],
      [{ merchantAId: "1", merchantBId: "2" }],
    );
    expect(merges.map((each) => [each.keep.name, each.merge.name])).toEqual([
      ["Costco", "Costco Bath"],
      ["Costco Bath", "Costco Wholesale"],
    ]);
  });
});
