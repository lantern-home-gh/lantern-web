// write-refusals.test.ts: how a refused queued write's toast is worded, by whether it waited for the server and by the
// answer's status and code.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { refusalWords, waitedForServer } from "./write-refusals";

const api = (status: number, code: string, detail?: string) =>
  new ApiError({ type: "about:blank", title: "Problem", status, code, detail });

const online = { titled: true, queued: false };

describe("refusalWords", () => {
  // #1391: every refusal said "made offline", even for a check sent while online and refused at once.
  it("DSP-8: says made offline only for a write that waited for the server", () => {
    const error = api(409, "already_done");
    expect(refusalWords(error, { titled: true, queued: true }).title).toBe("refused");
    expect(refusalWords(error, { titled: false, queued: true }).title).toBe("refusedUntitled");
    expect(refusalWords(error, { titled: true, queued: false }).title).toBe("notSaved");
    expect(refusalWords(error, { titled: false, queued: false }).title).toBe("notSavedUntitled");
  });

  it("DSP-8: keeps the server's state standing for a 404 or a 409", () => {
    expect(refusalWords(api(404, "not_found"), online).reason).toBe("serverWins");
    expect(refusalWords(api(409, "already_done"), online).reason).toBe("serverWins");
    expect(refusalWords(api(409, "paused"), online).reason).toBe("serverWins");
  });

  it("DSP-8: says the server kept failing for a 5xx", () => {
    expect(refusalWords(api(500, "internal"), online).reason).toBe("serverFailed");
    expect(refusalWords(api(503, "unavailable"), online).reason).toBe("serverFailed");
  });

  it("DSP-8: says a change isn't allowed for a 403, whatever its detail", () => {
    expect(refusalWords(api(403, "forbidden", "Not for a display."), online)).toEqual({
      title: "notSaved",
      reason: "forbidden",
    });
  });

  // #1391: the chores' and habits' refusals got the "changed elsewhere" wording, which was never why.
  it("CHR-3, CHR-5, RWD-6: words the chores', routines', and habits' codes", () => {
    const reasonOf = (code: string) => refusalWords(api(422, code, "Server words."), online);
    expect(reasonOf("not_yet")).toEqual({ title: "notSaved", reason: "notYet" });
    expect(reasonOf("future_date")).toEqual({ title: "notSaved", reason: "notYet" });
    expect(reasonOf("too_old")).toEqual({ title: "notSaved", reason: "tooOld" });
    expect(reasonOf("not_assignee")).toEqual({ title: "notSaved", reason: "notAssignee" });
    expect(reasonOf("member_required")).toEqual({ title: "notSaved", reason: "memberRequired" });
  });

  it("DSP-8: gives the server's detail for another refusal, or a plain reason without one", () => {
    expect(refusalWords(api(422, "one_assignee", "Only one person."), online)).toEqual({
      title: "notSaved",
      reason: "invalid",
      detail: "Only one person.",
    });
    expect(refusalWords(api(400, "validation"), online)).toEqual({
      title: "notSaved",
      reason: "invalid",
    });
    expect(refusalWords(api(422, "not_grocery", ""), online)).toEqual({
      title: "notSaved",
      reason: "invalid",
    });
  });

  it("DSP-8: says the answer couldn't be read for one that failed its schema or wasn't JSON", () => {
    expect(refusalWords(new z.ZodError([]), online).reason).toBe("unreadable");
    expect(refusalWords(new SyntaxError("Unexpected token"), online).reason).toBe("unreadable");
  });
});

describe("waitedForServer", () => {
  const pending = { status: "pending", isPaused: false, failureReason: null };

  it("DSP-8: holds for a paused write, or one retrying after a network failure or a timeout", () => {
    expect(waitedForServer({ ...pending, isPaused: true })).toBe(true);
    expect(waitedForServer({ ...pending, failureReason: new TypeError("Failed to fetch") })).toBe(
      true,
    );
    expect(
      waitedForServer({
        ...pending,
        failureReason: new DOMException("Timed out", "TimeoutError"),
      }),
    ).toBe(true);
  });

  it("DSP-8: doesn't for a write in flight, one retrying after a 5xx, or one already settled", () => {
    expect(waitedForServer(pending)).toBe(false);
    expect(waitedForServer({ ...pending, failureReason: api(503, "unavailable") })).toBe(false);
    expect(
      waitedForServer({ status: "error", isPaused: false, failureReason: new TypeError("x") }),
    ).toBe(false);
  });
});
