// state.test.ts: the wizard's step validation refuses what the Family editor and POST /setup later would.

import { SETUP_MEMBERS_MAX, setupRequestSchema } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  asksForToken,
  canAddMember,
  handoverFromHash,
  stepsFor,
  tokenFromHash,
  toSetupRequest,
  validateStep,
  type MemberDraft,
  type WizardState,
} from "./state";

const TODAY = "2031-03-12";

const state: WizardState = {
  token: "token",
  household: {
    name: "The Garcias",
    timezone: "Europe/London",
    locale: "en-GB",
    timeFormat: "h24",
    weekStart: 1,
    units: "metric",
  },
  location: { label: "", lat: "", lon: "" },
  admin: {
    name: "Alex",
    color: "coral",
    avatarEmoji: "",
    birthday: "1990-05-01",
    email: "alex@example.com",
    password: "correct horse battery",
    pin: "1234",
  },
  members: [],
  reports: true,
};

/**
 * A member as typed.
 *
 * @param key - Its key, also used to name it.
 * @param birthday - What was typed for the birthday.
 * @returns The draft.
 */
function member(key: number, birthday = ""): MemberDraft {
  return {
    key,
    name: `Kid ${String(key)}`,
    color: "teal",
    avatarEmoji: "",
    birthday,
    role: "child",
  };
}

describe("validateStep's birthdays", () => {
  // A future birthday got through the wizard, then the Family editor refused every save of that member.
  it("refuses a member's birthday after today, as the Family editor does", () => {
    const members = [member(1, "2031-03-13"), member(2, TODAY), member(3, "2020-02-29")];
    expect(validateStep("members", { ...state, members }, TODAY)).toEqual({
      "members.0.birthday": "birthday",
    });
  });

  it("refuses the admin's future birthday and takes today's", () => {
    expect(
      validateStep("admin", { ...state, admin: { ...state.admin, birthday: "2032-01-01" } }, TODAY),
    ).toEqual({ "admin.birthday": "birthday" });
    expect(
      validateStep("admin", { ...state, admin: { ...state.admin, birthday: TODAY } }, TODAY),
    ).toEqual({});
  });

  it("still refuses a date that isn't whole, and takes none at all", () => {
    expect(
      validateStep("members", { ...state, members: [member(1, "2020-02"), member(2)] }, TODAY),
    ).toEqual({ "members.0.birthday": "birthday" });
  });
});

describe("canAddMember", () => {
  // POST /setup takes 20 members; a 21st failed only at Create household, as a generic error.
  it("offers another member until the setup request's limit", () => {
    const upTo = (count: number) => Array.from({ length: count }, (_, index) => member(index + 1));
    expect(canAddMember([])).toBe(true);
    expect(canAddMember(upTo(SETUP_MEMBERS_MAX - 1))).toBe(true);
    expect(canAddMember(upTo(SETUP_MEMBERS_MAX))).toBe(false);
  });

  it("stops where the request schema does", () => {
    const members = Array.from({ length: SETUP_MEMBERS_MAX + 1 }, (_, index) => member(index + 1));
    const accepts = (drafts: readonly MemberDraft[]) =>
      setupRequestSchema.safeParse(toSetupRequest({ ...state, members: drafts })).success;
    expect(accepts(members.slice(0, SETUP_MEMBERS_MAX))).toBe(true);
    expect(accepts(members)).toBe(false);
  });
});

describe("tokenFromHash", () => {
  // HOST-2: the control plane opens the wizard at /setup#token=…, which never reaches the server's logs.
  it("reads the setup token from the address's fragment, and nothing from anything else", () => {
    expect(tokenFromHash("#token=Abc-123")).toBe("Abc-123");
    expect(tokenFromHash("#token=%20Abc%20")).toBe("Abc");
    expect(tokenFromHash("")).toBe("");
    expect(tokenFromHash("#other=1")).toBe("");
  });
});

// A hosted family's token comes in its setup link; asking for it again showed them a key they were never given.
describe("asksForToken", () => {
  it("asks only when no token came in the link, or the server refused the one that did", () => {
    expect(asksForToken(false, false)).toBe(true);
    expect(asksForToken(true, false)).toBe(false);
    expect(asksForToken(true, true)).toBe(true);
  });
});

// The owner already gave Lantern Home their name and email; setup shouldn't ask again.
describe("handoverFromHash", () => {
  it("reads the token, name, and email the account page's link carries", () => {
    expect(handoverFromHash("#token=abc&name=Sam%20Garcia&email=sam%40example.com")).toEqual({
      token: "abc",
      name: "Sam Garcia",
      email: "sam@example.com",
    });
    expect(handoverFromHash("#token=abc")).toEqual({ token: "abc", name: "", email: "" });
  });

  it("leaves out a name too long or an email that isn't one", () => {
    expect(handoverFromHash(`#token=abc&name=${"x".repeat(81)}&email=not-an-email`)).toEqual({
      token: "abc",
      name: "",
      email: "",
    });
  });
});

describe("the reports step", () => {
  // TEL-1: an install that sends reports nowhere never asks, and the free plan never needs an answer.
  it("TEL-1: shows only where reports go somewhere, before the review", () => {
    expect(stepsFor("hidden")).not.toContain("reports");
    expect(stepsFor("ask")).toEqual([
      "household",
      "location",
      "admin",
      "members",
      "reports",
      "review",
    ]);
    expect(stepsFor("always")).toContain("reports");
  });

  it("TEL-1: sends the answer only where the step asked, so the household stays unanswered otherwise", () => {
    expect(toSetupRequest({ ...state, reports: false }, "ask").reports).toBe(false);
    expect(toSetupRequest(state, "ask").reports).toBe(true);
    expect("reports" in toSetupRequest(state, "always")).toBe(false);
    expect("reports" in toSetupRequest(state)).toBe(false);
    expect(setupRequestSchema.safeParse(toSetupRequest(state, "ask")).success).toBe(true);
  });
});
