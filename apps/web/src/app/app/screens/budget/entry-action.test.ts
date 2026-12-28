// entry-action.test.ts: what a transaction's row opens, on the Transactions page and in a category opened on the Month
// page: one's own payment the editor, one's share of someone else's Refile and Send back, anything else nothing.

import { describe, expect, it } from "vitest";
import { entryAction } from "./entry-action";

const ALEX = "01900000-0000-7000-8000-000000000001";
const SAM = "01900000-0000-7000-8000-000000000002";
const CATEGORY = "01900000-0000-7000-8000-0000000000c1";

const share = (memberId: string, amount: number) => ({
  id: "01900000-0000-7000-8000-0000000000a1",
  memberId,
  categoryId: CATEGORY,
  amount,
  addedByMemberId: SAM,
});
// Sam paid 40.00, split with Alex; the budget shown reads its own share of it.
const paidBySam = (budgetOwner: string) => ({
  paidByMemberId: SAM,
  amount: 4000,
  share: share(budgetOwner, 2000),
  split: null,
});

describe("entryAction", () => {
  // #1854: the Month page's transactions open the editor as the Transactions page's do.
  it("BUD-3: opens the editor on one's own payment", () => {
    expect(entryAction(paidBySam(SAM), SAM)).toBe("edit");
  });

  it("BUD-4: opens Refile and Send back on one's share of someone else's payment", () => {
    expect(entryAction(paidBySam(ALEX), ALEX)).toBe("share");
  });

  // A bill across categories (BUD-9): a share of any part is one's own to refile.
  it("BUD-9: finds one's share among a bill's parts", () => {
    const bill = {
      ...paidBySam(ALEX),
      parts: [
        {
          id: "01900000-0000-7000-8000-0000000000b1",
          categoryId: CATEGORY,
          amount: 1000,
          share: null,
          split: null,
        },
        {
          id: "01900000-0000-7000-8000-0000000000b2",
          categoryId: CATEGORY,
          amount: 3000,
          share: share(ALEX, 1500),
          split: null,
        },
      ],
    };
    expect(entryAction(bill, ALEX)).toBe("share");
  });

  // Only the payer may change it (403 payer_only), and a budget shared with one is read only.
  it("opens nothing in a budget shared with one, or without a signed-in adult", () => {
    expect(entryAction(paidBySam(SAM), ALEX)).toBeNull();
    expect(entryAction(paidBySam(SAM), null)).toBeNull();
  });
});
