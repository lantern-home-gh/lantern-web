// idempotency.int.test.ts: the stored outcomes behave as SPEC Sections 4.5 and 7 ask.

// A key runs its mutation once, a duplicate gets the stored answer, a duplicate during the run is told to try again, a
// placeholder another process left is taken over at once and this process's own once stale, only one of several
// duplicates takes a placeholder over, the old run never overwrites the newer claim, a different request under the same
// key is refused even while pending, a 5xx or a throw isn't stored, a failed store still answers, and keys are scoped
// to their principal.

import { nowInstant } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { fromInstant } from "../db/dates";
import { ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import type { Logger } from "../logger";
import { fingerprintRequest, idempotencyPrincipal, withIdempotency } from "./idempotency";

const db = getDb();
const hash = fingerprintRequest(
  "POST",
  "/api/v1/events",
  '{"title":"x"}',
  "0123456789abcdef0123456789abcdef",
);

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A mutation that counts how often it ran and answers 201.
 *
 * @param delayMs - How long it takes.
 * @returns The run function and its counter.
 */
function countingRun(delayMs = 0) {
  const counter = { runs: 0 };
  const run = async () => {
    counter.runs += 1;
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
    return { status: 201, contentType: "application/json", body: { id: "e1", runs: counter.runs } };
  };
  return { run, counter };
}

/**
 * A mutation that waits until it's let go, so a test can act while it runs.
 *
 * @param body - What it answers with.
 * @returns The run function, a promise that settles once it has started, and the function that lets it finish.
 */
function gatedRun(body: unknown) {
  let started!: () => void;
  let release!: () => void;
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run = async () => {
    started();
    await gate;
    return { status: 201, contentType: "application/json", body };
  };
  return { run, running, release };
}

/**
 * Moves a key's claim back past the run budget, as if its run had died long ago.
 *
 * @param key - The key.
 */
async function ageClaim(key: string): Promise<void> {
  await db.idempotencyKey.updateMany({
    where: { key },
    data: { createdAt: fromInstant(nowInstant().subtract({ minutes: 6 })) },
  });
}

/**
 * A client whose `idempotencyKey` methods are replaced, to fail or to wait at a chosen point.
 *
 * @param client - The real client.
 * @param replacements - The methods to replace, by name.
 * @returns The client with those methods replaced.
 */
function withKeyMethods(client: Db, replacements: Record<string, unknown>): Db {
  const keys = new Proxy(client.idempotencyKey, {
    get: (target, property, receiver) =>
      typeof property === "string" && property in replacements
        ? replacements[property]
        : (Reflect.get(target, property, receiver) as unknown),
  });
  return new Proxy(client, {
    get: (target, property, receiver) =>
      property === "idempotencyKey" ? keys : (Reflect.get(target, property, receiver) as unknown),
  });
}

/**
 * A client whose `idempotencyKey` method fails, as when the database goes away just then.
 *
 * @param client - The real client.
 * @param method - `updateMany` to fail the store, `deleteMany` to fail the release.
 * @returns The client with that one method failing.
 */
function failingKeys(client: Db, method: "updateMany" | "deleteMany"): Db {
  return withKeyMethods(client, { [method]: () => Promise.reject(new Error("connection lost")) });
}

/**
 * A client whose first `idempotencyKey.updateMany` calls wait until all of them have arrived, so several duplicates
 * have each read the same placeholder before any of them tries to take it over.
 *
 * @param client - The real client.
 * @param callers - How many calls to hold back until they meet.
 * @returns The client.
 */
function meetingAtTakeover(client: Db, callers: number): Db {
  let arrived = 0;
  let meet!: () => void;
  const met = new Promise<void>((resolve) => {
    meet = resolve;
  });
  return withKeyMethods(client, {
    updateMany: async (args: Prisma.IdempotencyKeyUpdateManyArgs) => {
      if (arrived < callers) {
        arrived += 1;
        if (arrived === callers) meet();
        await met;
      }
      return client.idempotencyKey.updateMany(args);
    },
  });
}

describe("withIdempotency", () => {
  it("runs once and replays the stored answer", async () => {
    const scope = { principalId: "user:jo", key: "k1", requestHash: hash };
    const { run, counter } = countingRun();
    const first = await withIdempotency(db, scope, run);
    const second = await withIdempotency(db, scope, run);
    expect(counter.runs).toBe(1);
    expect(first).toEqual({
      replayed: false,
      response: { status: 201, contentType: "application/json", body: { id: "e1", runs: 1 } },
    });
    expect(second).toEqual({ ...first, replayed: true });
  });

  // #1340: the run holds no transaction, so a duplicate no longer waits on the row's lock; the offline queue retries it.
  it("tells a duplicate to try again while the first runs, then replays the outcome", async () => {
    const scope = { principalId: "user:jo", key: "k2", requestHash: hash };
    const first = gatedRun({ id: "e2" });
    const pending = withIdempotency(db, scope, first.run);
    await first.running;
    const { run: second, counter } = countingRun();
    await expect(withIdempotency(db, scope, second)).rejects.toMatchObject({
      code: "idempotency_pending",
    });
    first.release();
    expect((await pending).replayed).toBe(false);
    expect(await withIdempotency(db, scope, second)).toEqual({
      replayed: true,
      response: { status: 201, contentType: "application/json", body: { id: "e2" } },
    });
    expect(counter.runs).toBe(0);
  });

  // A deploy or a crash cut the run off: its transaction used to roll back with its connection and free the key at
  // once, and the offline queue's next attempt must not wait out the run budget now either.
  it("takes over at once a placeholder another process claimed", async () => {
    const scope = { principalId: "user:jo", key: "k10", requestHash: hash };
    await db.idempotencyKey.create({
      data: { ...scope, statusCode: 0, response: { claimedBy: "a-process-that-stopped" } },
    });
    const { run, counter } = countingRun();
    expect(await withIdempotency(db, scope, run)).toEqual({
      replayed: false,
      response: { status: 201, contentType: "application/json", body: { id: "e1", runs: 1 } },
    });
    expect((await withIdempotency(db, scope, run)).replayed).toBe(true);
    expect(counter.runs).toBe(1);
  });

  // This process's run ended without removing its placeholder (the database failed just then); without a takeover
  // its key would answer pending for a week.
  it("takes over this process's own placeholder once it's older than the run budget", async () => {
    const scope = { principalId: "user:jo", key: "k6", requestHash: hash };
    await expect(
      withIdempotency(failingKeys(db, "deleteMany"), scope, () =>
        Promise.reject(new Error("boom")),
      ),
    ).rejects.toThrow("boom");
    const { run, counter } = countingRun();
    await expect(withIdempotency(db, scope, run)).rejects.toMatchObject({
      code: "idempotency_pending",
    });
    await ageClaim("k6");
    const taken = await withIdempotency(db, scope, run);
    expect(taken).toEqual({
      replayed: false,
      response: { status: 201, contentType: "application/json", body: { id: "e1", runs: 1 } },
    });
    expect((await withIdempotency(db, scope, run)).replayed).toBe(true);
    expect(counter.runs).toBe(1);
  });

  // The takeover matches the old claim's time, so of duplicates that all read the same stale placeholder only one takes
  // it and runs; without that, each would take it over and run the mutation.
  it("lets only one of several duplicates take a stale placeholder over", async () => {
    const scope = { principalId: "user:jo", key: "k11", requestHash: hash };
    await expect(
      withIdempotency(failingKeys(db, "deleteMany"), scope, () =>
        Promise.reject(new Error("boom")),
      ),
    ).rejects.toThrow("boom");
    await ageClaim("k11");
    const meeting = meetingAtTakeover(db, 2);
    const runs = [gatedRun({ id: "a" }), gatedRun({ id: "b" })];
    let starts = 0;
    const results = Promise.allSettled(
      runs.map((gated) =>
        withIdempotency(meeting, scope, () => {
          starts += 1;
          return gated.run();
        }),
      ),
    );
    await Promise.race(runs.map((gated) => gated.running));
    for (const gated of runs) gated.release();
    const settled = await results;
    expect(starts).toBe(1);
    expect(settled.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const refused = settled.filter((result) => result.status === "rejected");
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toMatchObject({ code: "idempotency_pending" });
  });

  // The claim's time is matched on store, so a run slower than the budget, finishing while the run that took over is
  // still going, neither stores its outcome over the newer claim nor stops that one from storing its own.
  it("keeps the newer claim when a run that was taken over finishes", async () => {
    const scope = { principalId: "user:jo", key: "k7", requestHash: hash };
    const warnings: unknown[] = [];
    const logger = { warn: (...args: unknown[]) => warnings.push(args) };
    const slow = gatedRun({ id: "slow" });
    const slowResult = withIdempotency(db, scope, slow.run, {
      logger: logger as unknown as Logger,
    });
    await slow.running;
    await ageClaim("k7");
    const fast = gatedRun({ id: "fast" });
    const fastResult = withIdempotency(db, scope, fast.run);
    await fast.running;
    slow.release();
    // The slow run still answers its own request with what it did, and says it outlasted its claim.
    expect((await slowResult).response?.body).toEqual({ id: "slow" });
    expect(warnings).toHaveLength(1);
    fast.release();
    expect((await fastResult).response?.body).toEqual({ id: "fast" });
    const replay = await withIdempotency(db, scope, countingRun().run);
    expect(replay).toMatchObject({ replayed: true, response: { body: { id: "fast" } } });
  });

  it("removes the placeholder when the run throws, so a retry runs again", async () => {
    const scope = { principalId: "user:jo", key: "k8", requestHash: hash };
    await expect(
      withIdempotency(db, scope, () => Promise.reject(new Error("boom"))),
    ).rejects.toThrow("boom");
    expect(await db.idempotencyKey.count({ where: { key: "k8" } })).toBe(0);
    const { run, counter } = countingRun();
    expect((await withIdempotency(db, scope, run)).replayed).toBe(false);
    expect(counter.runs).toBe(1);
  });

  // The mutation's writes have committed by then: a 500 would only make the client retry a write that landed.
  it("answers with the fresh outcome when storing it fails", async () => {
    const scope = { principalId: "user:jo", key: "k9", requestHash: hash };
    const errors: unknown[] = [];
    const logger = { error: (...args: unknown[]) => errors.push(args) };
    const result = await withIdempotency(failingKeys(db, "updateMany"), scope, countingRun().run, {
      logger: logger as unknown as Logger,
    });
    expect(result).toEqual({
      replayed: false,
      response: { status: 201, contentType: "application/json", body: { id: "e1", runs: 1 } },
    });
    expect(errors).toHaveLength(1);
  });

  it("refuses the same key for a different request", async () => {
    const scope = { principalId: "user:jo", key: "k3", requestHash: hash };
    await withIdempotency(db, scope, countingRun().run);
    await expect(
      withIdempotency(db, { ...scope, requestHash: "other" }, countingRun().run),
    ).rejects.toThrow(ValidationFailedError);
  });

  // Taking the placeholder over for another request would leave the request it belongs to refused as a mismatch when
  // its own retry comes, a final answer the offline queue drops.
  it("refuses a different request under a placeholder, even one it could take over", async () => {
    const scope = { principalId: "user:jo", key: "k12", requestHash: hash };
    await db.idempotencyKey.create({
      data: { ...scope, statusCode: 0, response: { claimedBy: "a-process-that-stopped" } },
    });
    const { run, counter } = countingRun();
    await expect(
      withIdempotency(db, { ...scope, requestHash: "other" }, run),
    ).rejects.toMatchObject({ code: "idempotency_mismatch" });
    expect(counter.runs).toBe(0);
    const stored = await db.idempotencyKey.findUniqueOrThrow({
      where: { principalId_key: { principalId: scope.principalId, key: scope.key } },
    });
    expect(stored.requestHash).toBe(hash);
    expect((await withIdempotency(db, scope, run)).replayed).toBe(false);
    expect(counter.runs).toBe(1);
  });

  it("scopes keys to the principal", async () => {
    const jo = countingRun();
    const sam = countingRun();
    await withIdempotency(db, { principalId: "user:jo", key: "k4", requestHash: hash }, jo.run);
    await withIdempotency(db, { principalId: "user:sam", key: "k4", requestHash: hash }, sam.run);
    expect([jo.counter.runs, sam.counter.runs]).toEqual([1, 1]);
    expect(idempotencyPrincipal({ kind: "anonymous" })).toBeNull();
    expect(
      idempotencyPrincipal({
        kind: "device",
        deviceId: "d1",
        permissions: { editEvents: true, editLists: true },
      }),
    ).toBe("device:d1");
  });

  it("stores nothing for a run with no outcome, so a retry runs again", async () => {
    const scope = { principalId: "user:jo", key: "k5", requestHash: hash };
    let runs = 0;
    const failing = () => {
      runs += 1;
      return Promise.resolve(null);
    };
    expect(await withIdempotency(db, scope, failing)).toEqual({ replayed: false, response: null });
    expect(await withIdempotency(db, scope, failing)).toEqual({ replayed: false, response: null });
    expect(runs).toBe(2);
    expect(await db.idempotencyKey.count({ where: { key: "k5" } })).toBe(0);
  });
});
