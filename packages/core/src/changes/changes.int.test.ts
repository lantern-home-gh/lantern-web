// changes.int.test.ts: notices travel through Postgres (SPEC Section 4.4).

// One published in a committed transaction reaches a listener, one in a rolled-back transaction doesn't, an oversized
// one arrives without ids, and a listener whose connection is killed reconnects, tells its subscribers, and receives
// again.

import type { ChangeNotice } from "@app/shared";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { createLogger } from "../logger";
import { ChangeListener } from "./listener";
import { publishChange } from "./notify";

const db = getDb();
const url = process.env.DATABASE_URL ?? "";
const received: ChangeNotice[] = [];
let resets = 0;
let listener: ChangeListener;

beforeAll(async () => {
  listener = new ChangeListener({
    connectionString: url,
    logger: createLogger("changes-test"),
    reconnectDelayMs: 50,
  });
  listener.subscribe({
    onChange: (notice) => received.push(notice),
    onReset: () => {
      resets += 1;
    },
  });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

/**
 * Waits until the condition holds, or fails after two seconds (the budget SPEC Section 4.4 gives a notice).
 *
 * @param condition - Checked every 20 ms.
 * @returns Resolves when it holds.
 * @throws Error after the budget.
 */
async function waitFor(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for the condition.");
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
}

describe("publishChange", () => {
  it("delivers a notice on commit, with its ids", async () => {
    await db.$transaction(async (tx) => {
      await publishChange(tx, ["member"], ["m1"]);
    });
    await waitFor(() => received.length === 1);
    expect(received[0]).toEqual({ entities: ["member"], ids: ["m1"] });
  });

  it("delivers nothing from a rolled-back transaction", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await publishChange(tx, ["member"], ["m2"]);
        throw new Error("roll back");
      }),
    ).rejects.toThrow("roll back");
    await db.$transaction(async (tx) => {
      await publishChange(tx, ["household"]);
    });
    await waitFor(() => received.length === 2);
    expect(received[1]).toEqual({ entities: ["household"] });
  });

  it("drops the ids of a notice that would exceed the payload limit", async () => {
    const ids = Array.from(
      { length: 300 },
      (_, i) => `0199e000-0000-7000-8000-${String(i).padStart(12, "0")}`,
    );
    await db.$transaction(async (tx) => {
      await publishChange(tx, ["event"], ids);
    });
    await waitFor(() => received.length === 3);
    expect(received[2]).toEqual({ entities: ["event"] });
  });
});

describe("ChangeListener", () => {
  it("reconnects after its connection is killed, reports the reset, and receives again", async () => {
    // Kill the LISTEN backend from another connection, as a database restart would. Only this file's: the view
    // covers the whole server, where other test files' databases hold listeners of their own (issue #96).
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    try {
      const killed = await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND datname = current_database() AND query = 'LISTEN lantern_changes'",
      );
      expect(killed.rowCount).toBe(1);
    } finally {
      await admin.end();
    }
    await waitFor(() => resets === 1);
    await db.$transaction(async (tx) => {
      await publishChange(tx, ["calendar"], ["c1"]);
    });
    await waitFor(() => received.length === 4);
    expect(received[3]).toEqual({ entities: ["calendar"], ids: ["c1"] });
  });

  // The inbox watcher's listener is stopped moments after the worker starts on a quick SIGTERM; a connect still under
  // way used to finish afterwards and hold its connection open, so the worker never exited (#830).
  it("leaves no connection behind when stopped while connecting", async () => {
    const early = new ChangeListener({
      connectionString: url,
      logger: createLogger("changes-test"),
    });
    const starting = early.start();
    await early.stop();
    await starting;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    try {
      const listening = await admin.query(
        "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND query = 'LISTEN lantern_changes' AND state <> 'disconnected'",
      );
      // Only this file's own listener, started in beforeAll.
      expect(listening.rows[0]).toEqual({ count: 1 });
    } finally {
      await admin.end();
    }
  });
});
