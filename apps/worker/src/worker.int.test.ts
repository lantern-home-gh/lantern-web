// worker.int.test.ts: the bundled worker, run as its own process against this file's database, the way the image runs
// it: it starts, processes jobs, renders relatives' photos, logs a job that fails, and stops cleanly on SIGTERM.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { APPROVE_UPLOAD_QUEUE, RESET_DEMO_QUEUE, getDb } from "@app/core";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildHeicThread, buildWorker } from "../build";

/** One parsed line of the worker's JSON log. */
interface LogLine {
  readonly msg?: string;
  readonly level?: number;
  readonly password?: string;
  readonly queue?: string;
  readonly outcome?: string;
  readonly err?: { readonly message?: string };
}

const connectionString = String(process.env.DATABASE_URL);
const db = getDb();
let directory: string;
let bundle: string;

beforeAll(async () => {
  // Built fresh from source rather than taken from dist/, so the test never runs a stale bundle, but into a folder
  // under dist/, where the local stack runs it, so what the bundle leaves out (sharp) resolves as it does there.
  const dist = fileURLToPath(new URL("../dist/", import.meta.url));
  await mkdir(dist, { recursive: true });
  directory = await mkdtemp(join(dist, "test-"));
  bundle = join(directory, "worker.mjs");
  await Promise.all([buildWorker(bundle), buildHeicThread(join(directory, "heic-thread.mjs"))]);
}, 60_000);

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
  await db.$disconnect();
});

/**
 * Starts a pg-boss that only sends, standing in for the web app. It doesn't supervise or schedule, so it leaves the
 * worker's maintenance alone.
 *
 * @returns It, started.
 */
async function startSender(): Promise<PgBoss> {
  const sender = new PgBoss({
    connectionString,
    schema: "pgboss",
    supervise: false,
    schedule: false,
  });
  await sender.start();
  return sender;
}

/**
 * A photo fixture's bytes, from @app/core's images (its fixtures/README.md describes each).
 *
 * @param name - The file's name.
 * @returns Its bytes.
 */
function fixture(name: string): Uint8Array {
  return new Uint8Array(
    readFileSync(new URL(`../../../packages/core/src/images/fixtures/${name}`, import.meta.url)),
  );
}

/**
 * Starts the bundle in a child process, collecting its log lines.
 *
 * @param env - Variables to add to (or override in) the process environment; `APP_ENV` is `prod` and `APP_SECRET_KEY`
 *   a test key unless given.
 * @returns The process, its log so far, and a function that resolves once a line with the given message appears, or
 *   rejects if the process exits first.
 */
function startBundle(env: Record<string, string> = {}): {
  child: ChildProcessWithoutNullStreams;
  log: LogLine[];
  waitFor: (msg: string) => Promise<void>;
} {
  const child = spawn(process.execPath, [bundle], {
    // Production by default, so the demo seed stays out of the tests that aren't about it, and with the secret every
    // deployment has: the worker makes the household's key pair for notifications at start, and logs an error without
    // one.
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      APP_LOG_LEVEL: "info",
      APP_ENV: "prod",
      APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
      ...env,
    },
  });
  const log: LogLine[] = [];
  const waiting: { msg: string; resolve: () => void; reject: (error: Error) => void }[] = [];
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  createInterface({ input: child.stdout }).on("line", (text) => {
    const line = JSON.parse(text) as LogLine;
    log.push(line);
    for (const waiter of waiting.filter((w) => w.msg === line.msg)) waiter.resolve();
  });
  // A crash fails the test at once with the reason, instead of after the timeout.
  child.on("exit", (code) => {
    for (const waiter of waiting) {
      waiter.reject(
        new Error(`The worker exited (${String(code)}) before logging "${waiter.msg}".\n${stderr}`),
      );
    }
  });
  const waitFor = (msg: string): Promise<void> =>
    log.some((line) => line.msg === msg)
      ? Promise.resolve()
      : new Promise((resolve, reject) => {
          waiting.push({ msg, resolve, reject });
        });
  return { child, log, waitFor };
}

describe("the worker process", () => {
  it("processes a job, then stops cleanly on SIGTERM", async () => {
    const { child, log, waitFor } = startBundle();
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    await waitFor("Worker started");

    const sender = await startSender();
    try {
      const id = await sender.send("heartbeat", {});
      expect(id).not.toBeNull();
      await expect
        .poll(async () => (await sender.findJobs("heartbeat", { id: String(id) }))[0]?.state, {
          timeout: 15_000,
        })
        .toBe("completed");
    } finally {
      await sender.stop({ graceful: false });
    }
    expect(log.some((line) => line.msg === "Heartbeat")).toBe(true);

    // A process that doesn't exit after stopping has left a connection or timer open; Docker would kill it. Well inside
    // Docker's 10 seconds: the database client's pool, left open, kept the process alive for its 10-second idle
    // timeout after the last query (#1085).
    const signalledAt = Date.now();
    child.kill("SIGTERM");
    expect(await exited).toBe(0);
    expect(Date.now() - signalledAt).toBeLessThan(5_000);
    expect(log.map((line) => line.msg)).toContain("Worker stopped");
    // Nothing logged at error level (50) or above during the run.
    expect(log.filter((line) => (line.level ?? 0) >= 50)).toEqual([]);
  }, 60_000);

  // Issue #96: the handlers used to go in only after start, so a SIGTERM in that window killed the process by signal
  // (exit code null). "Starting" is logged once they are in, before pg-boss connects.
  it("stops cleanly on a SIGTERM that arrives while it is starting", async () => {
    const { child, log, waitFor } = startBundle();
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    await waitFor("Starting");
    child.kill("SIGTERM");

    expect(await exited).toBe(0);
    const messages = log.map((line) => line.msg);
    expect(messages).toContain("Stopping");
    expect(messages).toContain("Worker stopped");
  }, 60_000);

  // An older version scheduled it, and pg-boss would queue it every minute for good with nobody to take it (#2168).
  it("starts again on a database it has already set up, and drops the schedule of a job that's gone", async () => {
    const first = startBundle();
    await first.waitFor("Worker started");
    first.child.kill("SIGTERM");
    await new Promise((resolve) => {
      first.child.on("exit", resolve);
    });
    const sender = await startSender();
    await sender.createQueue("fetch-linked-photos");
    await sender.schedule("fetch-linked-photos", "* * * * *");

    const second = startBundle();
    const exited = new Promise<number | null>((resolve) => {
      second.child.on("exit", resolve);
    });
    await second.waitFor("Worker started");
    const scheduled = (await sender.getSchedules()).map((schedule) => schedule.name);
    await sender.stop({ graceful: false });
    second.child.kill("SIGTERM");

    expect(await exited).toBe(0);
    expect(scheduled).not.toContain("fetch-linked-photos");
    expect(scheduled).toContain("send-link-shares");
  }, 60_000);

  // SET-3, OPS-6: outside production the worker loads the demo household into an empty database and prints the demo
  // admin's password once; a second start finds the household and loads nothing.
  it("loads the demo household into an empty database outside production, once", async () => {
    const env = {
      APP_ENV: "local",
      APP_BASE_URL: "http://localhost:3000",
      APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
    };
    const first = startBundle(env);
    await first.waitFor("Worker started");
    first.child.kill("SIGTERM");
    await new Promise((resolve) => {
      first.child.on("exit", resolve);
    });
    const seeded = first.log.filter((line) => line.password !== undefined);
    expect(seeded).toHaveLength(1);
    expect(first.log.filter((line) => (line.level ?? 0) >= 50)).toEqual([]);

    const second = startBundle(env);
    await second.waitFor("Worker started");
    second.child.kill("SIGTERM");
    await new Promise((resolve) => {
      second.child.on("exit", resolve);
    });
    expect(second.log.filter((line) => line.password !== undefined)).toEqual([]);
  }, 60_000);

  // Issue #651: the local stack runs the bundle from dist/, where sharp, left out of it, didn't resolve, so no photo
  // could be rendered. This bundle sits where that one does, the HEIC thread beside it, and approves a relative's
  // photos (PHO-8), the one job that renders a file as a phone sent it.
  it("renders approved photos, a HEIC through its thread too, with sharp found from beside the bundle", async () => {
    const data = await mkdtemp(join(tmpdir(), "worker-data-"));
    await mkdir(join(data, "uploads"));
    const link = await db.uploadLink.create({ data: { name: "Grandma", tokenHash: "worker" } });
    const uploads: string[] = [];
    for (const [name, extension, mimeType] of [
      ["jpeg-orientation-6.jpg", "jpg", "image/jpeg"],
      ["heic-rotated.heic", "heic", "image/heic"],
    ] as const) {
      const id = crypto.randomUUID();
      const file = `${id}.${extension}`;
      const bytes = fixture(name);
      await writeFile(join(data, "uploads", file), bytes);
      await db.photoUpload.create({
        data: {
          id,
          linkId: link.id,
          file,
          mimeType,
          bytes: bytes.length,
          decidedAt: new Date(),
        },
      });
      uploads.push(id);
    }
    const { child, log, waitFor } = startBundle({ APP_DATA_DIR: data });
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    await waitFor("Worker started");
    const sender = await startSender();
    try {
      for (const uploadId of uploads) await sender.send(APPROVE_UPLOAD_QUEUE, { uploadId });
      await expect
        .poll(
          async () =>
            db.photoUpload.findMany({
              where: { linkId: link.id },
              select: { status: true, photo: { select: { status: true, width: true } } },
            }),
          { timeout: 30_000 },
        )
        // Each fixture is 64 pixels wide once it's the right way up.
        .toEqual(
          uploads.map(() => ({ status: "approved", photo: { status: "ready", width: 64 } })),
        );
    } finally {
      await sender.stop({ graceful: false });
      child.kill("SIGTERM");
    }
    expect(await exited).toBe(0);
    await rm(data, { recursive: true, force: true });
    expect(log.filter((line) => (line.level ?? 0) >= 50)).toEqual([]);
  }, 60_000);

  it("PHO-2: doesn't start over a storage bucket that's partly set, and says which variables", async () => {
    const { child, log } = startBundle({ APP_S3_BUCKET: "photos" });
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    expect(await exited).toBe(1);
    expect(log.map(({ level, msg }) => [level, msg])).toEqual([
      [60, expect.stringContaining("APP_S3_ENDPOINT, APP_S3_ACCESS_KEY_ID")],
    ]);
  }, 30_000);

  it("PHO-2: starts while the storage bucket is down, and logs that it is", async () => {
    const { child, waitFor } = startBundle({
      APP_S3_ENDPOINT: "http://127.0.0.1:1",
      APP_S3_BUCKET: "photos",
      APP_S3_ACCESS_KEY_ID: "id",
      APP_S3_SECRET_ACCESS_KEY: "secret",
    });
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    await Promise.all([
      waitFor("Worker started"),
      waitFor(
        "The storage bucket failed its check, so uploaded photos may not show (docs/integrations/s3.md)",
      ),
    ]);
    child.kill("SIGTERM");
    expect(await exited).toBe(0);
  }, 60_000);

  // Issue #651: pg-boss keeps a failed job's error in its row and logs nothing, so the worker's log has to say.
  it("logs a job that fails, with its queue and error", async () => {
    const { child, log, waitFor } = startBundle();
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    await waitFor("Worker started");
    const sender = await startSender();
    try {
      // Reset to demo refuses in production, where this worker runs, which stands in for any job that throws. No
      // retries, so the test leaves no job queued for a worker started after it, whose error-level checks it would trip.
      const id = await sender.send(RESET_DEMO_QUEUE, {}, { retryLimit: 0 });
      await waitFor("Job failed");
      await expect
        .poll(async () => (await sender.findJobs(RESET_DEMO_QUEUE, { id: String(id) }))[0]?.state, {
          timeout: 15_000,
        })
        .toBe("failed");
    } finally {
      await sender.stop({ graceful: false });
      child.kill("SIGTERM");
    }
    expect(await exited).toBe(0);
    const failed = log.find((line) => line.msg === "Job failed");
    expect(failed).toMatchObject({ level: 50, queue: RESET_DEMO_QUEUE });
    expect(failed?.err?.message).toBeTruthy();
  }, 60_000);
});
