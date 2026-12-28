// chore-draft.test.ts: a chore's draft: its starting values, the check before saving, due times in order, each once,
// up to the limit, the draft read in and written back as only what changed, pausing, and when turns restart.

import { Temporal, type Chore } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  MAX_DUE_TIMES,
  choreDraftError,
  choreDraftOf,
  choreUpdateOf,
  emptyChoreDraft,
  newChoreBody,
  restartsTurns,
  withDueTime,
} from "./chore-draft";

const TODAY = Temporal.PlainDate.from("2031-03-12");

describe("emptyChoreDraft", () => {
  it("CHR-1: starts every day from today, anyone's, untimed, and on the displays", () => {
    expect(emptyChoreDraft(TODAY)).toMatchObject({
      startsOn: "2031-03-12",
      schedule: { kind: "daily", every: 1 },
      assigneeIds: [],
      dueTimes: [],
      showOnDisplay: true,
    });
  });
});

describe("choreDraftError", () => {
  it("asks for a title, then a first day", () => {
    const draft = emptyChoreDraft(TODAY);
    expect(choreDraftError(draft)).toBe("title");
    expect(choreDraftError({ ...draft, title: "  " })).toBe("title");
    expect(choreDraftError({ ...draft, title: "Bins out", startsOn: "" })).toBe("startsOn");
    expect(choreDraftError({ ...draft, title: "Bins out" })).toBeNull();
  });
});

describe("withDueTime", () => {
  it("CHR-1: keeps the times in order, each once", () => {
    expect(withDueTime(["18:00"], "07:30")).toEqual(["07:30", "18:00"]);
    expect(withDueTime(["07:30", "18:00"], "07:30")).toEqual(["07:30", "18:00"]);
  });

  it("stops at the API's limit", () => {
    const full = Array.from(
      { length: MAX_DUE_TIMES },
      (_, hour) => `${String(hour + 6).padStart(2, "0")}:00`,
    );
    expect(withDueTime(full, "05:00")).toBe(full);
  });
});

describe("choreDraftOf, newChoreBody, and choreUpdateOf", () => {
  const chore: Chore = {
    id: "0190f3a0-0000-7000-8000-0000000000c1",
    title: "Bins out",
    emoji: "🗑️",
    rrule: "BYDAY=TH;FREQ=WEEKLY",
    startsOn: TODAY,
    dueTimes: ["19:00"],
    points: 5,
    requiresApproval: false,
    showOnDisplay: true,
    rotation: "round_robin",
    assigneeIds: ["0190f3a0-0000-7000-8000-00000000000a", "0190f3a0-0000-7000-8000-00000000000b"],
    missedPolicy: "rollover",
    active: true,
  };

  // A rule stored in another spelling reads back as the same schedule; saving untouched must change nothing.
  it("CHR-1: reads a chore in, and an untouched draft changes nothing", () => {
    const draft = choreDraftOf(chore);
    expect(draft).toMatchObject({
      takeTurns: true,
      startsOn: "2031-03-12",
      schedule: { kind: "weekly", every: 1, days: [4] },
    });
    expect(choreUpdateOf(chore, draft)).toBeNull();
  });

  it("CHR-1: sends only what changed, with a schedule picked as its rule", () => {
    const draft = choreDraftOf(chore);
    expect(
      choreUpdateOf(chore, {
        ...draft,
        title: " Bins and recycling ",
        schedule: { kind: "weekly", every: 2, days: [4] },
      }),
    ).toEqual({ title: "Bins and recycling", rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH" });
  });

  it("CHR-1: takes turns only with two or more, and keeps a rule the picker doesn't offer", () => {
    const odd = { ...chore, rrule: "FREQ=DAILY;UNTIL=20310401" };
    const draft = choreDraftOf(odd);
    expect(draft.schedule).toBeNull();
    expect(choreUpdateOf(odd, { ...draft, assigneeIds: [chore.assigneeIds[0] ?? ""] })).toEqual({
      rotation: "none",
      assigneeIds: [chore.assigneeIds[0]],
    });
  });

  // #1344: a change notice refetches the chore while its editor is open; only this editor's edits may be sent.
  it("CHR-1: works a change out against the chore as the editor opened it, not as it is now", () => {
    const now: Chore = { ...chore, title: "Bins and recycling", showOnDisplay: false };
    const draft = { ...choreDraftOf(chore), points: 8 };
    expect(choreUpdateOf(chore, draft)).toEqual({ points: 8 });
    // Against the live chore, what changed elsewhere would go back as it was.
    expect(choreUpdateOf(now, draft)).toEqual({
      title: "Bins out",
      points: 8,
      showOnDisplay: true,
    });
  });

  // #1403: chores couldn't be paused in the app, though All chores shows "Paused".
  it("CHR-1: pauses and resumes a stored chore, and a new one is sent without Active", () => {
    const draft = choreDraftOf(chore);
    expect(draft.active).toBe(true);
    expect(choreUpdateOf(chore, { ...draft, active: false })).toEqual({ active: false });
    expect(choreUpdateOf({ ...chore, active: false }, draft)).toEqual({ active: true });
    expect(newChoreBody({ ...emptyChoreDraft(TODAY), title: "Bins" }, chore.id)).not.toHaveProperty(
      "active",
    );
  });

  // #1403: the server starts the turns again from today on these changes, dropping owed turns; the form says so.
  it("CHR-1: restarts the turns when the people, their order, or taking turns change", () => {
    const draft = choreDraftOf(chore);
    const [first = "", second = ""] = chore.assigneeIds;
    const third = "0190f3a0-0000-7000-8000-00000000000c";
    expect(restartsTurns(chore, draft)).toBe(false);
    expect(restartsTurns(chore, { ...draft, points: 8 })).toBe(false);
    expect(restartsTurns(chore, { ...draft, assigneeIds: [first, second, third] })).toBe(true);
    expect(restartsTurns(chore, { ...draft, assigneeIds: [second, first] })).toBe(true);
    expect(restartsTurns({ ...chore, rotation: "none" }, draft)).toBe(true);
  });

  it("CHR-1: says nothing of turns for a new chore, or one that won't take turns", () => {
    const draft = choreDraftOf(chore);
    expect(restartsTurns(null, draft)).toBe(false);
    expect(restartsTurns(chore, { ...draft, takeTurns: false, assigneeIds: [] })).toBe(false);
  });

  it("CHR-1: writes a new chore with the id it's given", () => {
    const body = newChoreBody(
      { ...emptyChoreDraft(TODAY), title: "Feed the cats", dueTimes: ["07:30", "18:00"] },
      "0190f3a0-0000-7000-8000-0000000000c2",
    );
    expect(body).toMatchObject({
      id: "0190f3a0-0000-7000-8000-0000000000c2",
      title: "Feed the cats",
      rrule: "FREQ=DAILY",
      dueTimes: ["07:30", "18:00"],
      rotation: "none",
    });
    expect(body.startsOn.equals(TODAY)).toBe(true);
  });
});
