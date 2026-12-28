// transaction.test.ts: serializable retries a serialization failure (#96) and readCommitted a deadlock (#418), each at
// its isolation, giving up with the retryable 409 after its attempts and never retrying another error.

// A fake client stands in for Prisma; nothing connects to a database.

import { describe, expect, it, vi } from "vitest";
import { ConflictError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import type { Db, Tx } from "./index";
import { SERIALIZABLE_ATTEMPTS, readCommitted, serializable } from "./transaction";

/**
 * The error Prisma's engine throws for a serialization failure.
 *
 * @returns A fresh one.
 */
const conflict = () =>
  new Prisma.PrismaClientKnownRequestError("could not serialize access", {
    code: "P2034",
    clientVersion: "test",
  });

/**
 * A client whose transactions fail with the given errors, in order, and then succeed.
 *
 * @param failures - What the first transactions throw.
 * @returns The client and the spy on its `$transaction`.
 */
function fakeDb(failures: Error[]) {
  const transaction = vi.fn(async (run: (tx: Tx) => Promise<unknown>) => {
    const failure = failures.shift();
    if (failure !== undefined) throw failure;
    return run({} as Tx);
  });
  return { db: { $transaction: transaction } as unknown as Db, transaction };
}

const noPause = { delayMs: () => 0 };

describe("serializable", () => {
  it("runs the change again after a serialization failure, and returns its result", async () => {
    const { db, transaction } = fakeDb([conflict(), conflict()]);
    await expect(
      serializable(db, "Try again.", () => Promise.resolve("done"), noPause),
    ).resolves.toBe("done");
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("gives up with the retryable 409 once every attempt has failed", async () => {
    const { db, transaction } = fakeDb(Array.from({ length: SERIALIZABLE_ATTEMPTS }, conflict));
    const result = serializable(db, "Try again.", () => Promise.resolve("done"), noPause);
    await expect(result).rejects.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toMatchObject({ code: "retry", message: "Try again." });
    expect(transaction).toHaveBeenCalledTimes(SERIALIZABLE_ATTEMPTS);
  });

  it("doesn't retry any other error", async () => {
    const other = new Error("unique violation");
    const { db, transaction } = fakeDb([other]);
    await expect(
      serializable(db, "Try again.", () => Promise.resolve("done"), noPause),
    ).rejects.toBe(other);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("pauses between attempts, longer each time", async () => {
    const delays: number[] = [];
    const { db } = fakeDb([conflict(), conflict(), conflict()]);
    await serializable(db, "Try again.", () => Promise.resolve("done"), {
      delayMs: (attempt) => {
        delays.push(attempt);
        return 0;
      },
    });
    expect(delays).toEqual([1, 2, 3]);
  });
});

describe("readCommitted", () => {
  // #418: products and their items lock rows of two tables, and three concurrent edits can still form a cycle; the
  // driver adapter reports Postgres's deadlock as the same write conflict, and a second run succeeds.
  it("runs the change again at read committed after a deadlock, and gives up with the 409", async () => {
    const { db, transaction } = fakeDb([conflict()]);
    await expect(
      readCommitted(db, "Try again.", () => Promise.resolve("done"), noPause),
    ).resolves.toBe("done");
    expect(transaction).toHaveBeenCalledTimes(2);
    // The spy is typed by the fake's one parameter; the options are the call's second argument.
    expect((transaction.mock.calls[0] as unknown[] | undefined)?.[1]).toMatchObject({
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
    const failing = fakeDb(Array.from({ length: SERIALIZABLE_ATTEMPTS }, conflict));
    await expect(
      readCommitted(failing.db, "Try again.", () => Promise.resolve("done"), noPause),
    ).rejects.toMatchObject({ code: "retry" });
  });
});
