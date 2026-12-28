// chore-may-check.test.ts: who may check off which column's chores, and on which days.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { mayCheckChores } from "./chore-may-check";

const MAYA = "0190a6a8-0000-7000-8000-000000000001";
const SAM = "0190a6a8-0000-7000-8000-000000000002";
const TODAY = Temporal.PlainDate.from("2031-03-12");
const YESTERDAY = TODAY.subtract({ days: 1 });
const TOMORROW = TODAY.add({ days: 1 });

describe("mayCheckChores", () => {
  it("MEM-1: a display, an adult, and an admin check every column today", () => {
    for (const columnId of [MAYA, null]) {
      expect(mayCheckChores({ surface: "display", columnId, day: TODAY, today: TODAY })).toBe(true);
      for (const role of ["adult", "admin"] as const) {
        expect(
          mayCheckChores({ surface: "app", role, selfId: SAM, columnId, day: TODAY, today: TODAY }),
        ).toBe(true);
      }
    }
  });

  it("MEM-1: a child checks their own column and anyone's, not a sibling's", () => {
    const child = {
      surface: "app",
      role: "child",
      selfId: MAYA,
      day: TODAY,
      today: TODAY,
    } as const;
    expect(mayCheckChores({ ...child, columnId: MAYA })).toBe(true);
    expect(mayCheckChores({ ...child, columnId: null })).toBe(true);
    expect(mayCheckChores({ ...child, columnId: SAM })).toBe(false);
  });

  it("MEM-1: the contributor, or nobody signed in, checks nothing", () => {
    const app = { surface: "app", selfId: MAYA, columnId: null, day: TODAY, today: TODAY } as const;
    expect(mayCheckChores({ ...app, role: "contributor" })).toBe(false);
    expect(mayCheckChores({ ...app, role: null })).toBe(false);
  });

  // #1391: the server refuses a day after today with 422 not_yet, so a check there showed done, then flipped back.
  it("CHR-3: nobody checks a day after the household's today", () => {
    expect(
      mayCheckChores({ surface: "display", columnId: null, day: TOMORROW, today: TODAY }),
    ).toBe(false);
    expect(
      mayCheckChores({
        surface: "app",
        role: "admin",
        selfId: SAM,
        columnId: MAYA,
        day: TODAY.add({ days: 7 }),
        today: TODAY,
      }),
    ).toBe(false);
    expect(
      mayCheckChores({
        surface: "app",
        role: "child",
        selfId: MAYA,
        columnId: MAYA,
        day: TOMORROW,
        today: TODAY,
      }),
    ).toBe(false);
  });

  it("CHR-3: an earlier day can still be checked, as the server allows", () => {
    expect(
      mayCheckChores({ surface: "display", columnId: SAM, day: YESTERDAY, today: TODAY }),
    ).toBe(true);
    expect(
      mayCheckChores({
        surface: "app",
        role: "child",
        selfId: MAYA,
        columnId: MAYA,
        day: YESTERDAY,
        today: TODAY,
      }),
    ).toBe(true);
  });
});
