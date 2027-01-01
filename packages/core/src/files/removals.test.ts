// removals.test.ts: a file that can't be removed stops neither the others nor the change that let them go, and is told
// of once.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { recordServerError } from "../reports/outbox";
import { removeAfterCommit } from "./removals";

const { error } = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("../logger", () => ({ createLogger: () => ({ error }) }));
vi.mock("../reports/outbox", () => ({ recordServerError: vi.fn(() => Promise.resolve(true)) }));

const db = {} as Db;

afterEach(() => {
  vi.clearAllMocks();
});

describe("removeAfterCommit", () => {
  it("tries every removal, and logs and reports the failures once", async () => {
    const first = new Error("Busy.");
    const removed: number[] = [];
    const removals = [0, 1, 2, 3].map((n) => () => {
      if (n === 1) throw first;
      if (n === 2) return Promise.reject(new Error("Busy too."));
      removed.push(n);
      return Promise.resolve();
    });
    expect(await removeAfterCommit(db, "purge-deleted", removals)).toBe(2);
    expect(removed).toEqual([0, 3]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toMatchObject({ err: first, failed: 2 });
    expect(vi.mocked(recordServerError).mock.calls).toEqual([
      [expect.any(Function), first, "purge-deleted"],
    ]);
  });

  it("says nothing when all went", async () => {
    expect(await removeAfterCommit(db, "purge-deleted", [() => Promise.resolve()])).toBe(0);
    expect(error).not.toHaveBeenCalled();
    expect(recordServerError).not.toHaveBeenCalled();
  });
});
