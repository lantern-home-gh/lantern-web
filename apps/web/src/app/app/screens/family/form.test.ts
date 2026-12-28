// form.test.ts: the member editor's validation and the bodies it sends: only changed fields on an update, with null
// to clear a field; the next free colour.

import { Temporal, type Member } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  emptyMemberForm,
  memberFormFrom,
  nextColor,
  toMemberUpdateBody,
  toNewMemberBody,
  validateMemberForm,
} from "./form";

const kit: Member = {
  id: "11111111-1111-7111-8111-111111111111",
  name: "Kit",
  color: "sky",
  avatarEmoji: "🐸",
  role: "child",
  birthday: Temporal.PlainDate.from("2018-02-28"),
  sortOrder: 2,
  active: true,
  email: null,
  hasPin: false,
};

describe("validateMemberForm", () => {
  it("needs a name, one emoji at most, and a birthday that is a past date", () => {
    expect(validateMemberForm(emptyMemberForm("coral"), "2026-10-16")).toEqual({
      name: "required",
    });
    expect(
      validateMemberForm(
        { name: "Ada", color: "coral", avatarEmoji: "ab", birthday: "2030-01-01", role: "adult" },
        "2026-10-16",
      ),
    ).toEqual({ avatarEmoji: "emoji", birthday: "birthday" });
    expect(
      validateMemberForm(
        { name: " Ada ", color: "coral", avatarEmoji: "🧑‍🚀", birthday: "2026-10-16", role: "adult" },
        "2026-10-16",
      ),
    ).toEqual({});
  });
});

describe("bodies", () => {
  it("builds a create body without empty optionals", () => {
    expect(toNewMemberBody({ ...emptyMemberForm("mint"), name: " Ada " })).toEqual({
      name: "Ada",
      color: "mint",
      role: "child",
    });
  });

  it("sends only the changed fields, and null to clear", () => {
    const form = memberFormFrom(kit);
    expect(toMemberUpdateBody(form, kit)).toEqual({});
    expect(
      toMemberUpdateBody({ ...form, name: "Kit D", avatarEmoji: "", birthday: "" }, kit),
    ).toEqual({
      name: "Kit D",
      avatarEmoji: null,
      birthday: null,
    });
    expect(toMemberUpdateBody({ ...form, role: "adult", color: "teal" }, kit)).toEqual({
      role: "adult",
      color: "teal",
    });
  });
});

describe("nextColor", () => {
  it("skips the colours in use", () => {
    expect(nextColor([])).toBe("coral");
    expect(nextColor([{ color: "coral" }, { color: "sky" }])).toBe("mint");
  });
});
