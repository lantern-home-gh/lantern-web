// entrypoint.test.ts: the migrate role's backup in docker/entrypoint.sh, with psql and pg_dump stood in for, its
// --stay-up mode, and docker/libpq-env.mjs, which hands them the database's connection.

// The password reaches psql and pg_dump in libpq's environment, never on their command line, where `ps` shows it to
// every user of the host; a failed dump stops the migration and leaves no partial file behind, nor does one an earlier
// run left (#1383).

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ENTRYPOINT = fileURLToPath(new URL("../docker/entrypoint.sh", import.meta.url));
const LIBPQ_ENV = fileURLToPath(new URL("../docker/libpq-env.mjs", import.meta.url));

/**
 * This environment without libpq's variables, so the ones a test sees come from the URL alone.
 *
 * @returns The variables.
 */
function cleanEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => !entry[0].startsWith("PG") && entry[1] !== undefined,
    ),
  );
}

/**
 * Evals libpq-env.mjs's output in sh, as the entrypoint does, then reports the variables a program it starts sees.
 *
 * @param databaseUrl - DATABASE_URL.
 * @param cwd - The directory the shell runs in.
 * @returns The exit status, the PG* variables, and what was printed to stderr.
 */
function libpqEnv(
  databaseUrl: string,
  cwd = tmpdir(),
): { status: number | null; env: Record<string, string>; stderr: string } {
  const report =
    "console.log(JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('PG')))))";
  const result = spawnSync(
    "sh",
    [
      "-c",
      'libpq_env="$("$RUNTIME" "$HELPER")" && eval "$libpq_env" && exec "$RUNTIME" -e "$REPORT"',
    ],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...cleanEnv(),
        DATABASE_URL: databaseUrl,
        RUNTIME: process.execPath,
        HELPER: LIBPQ_ENV,
        REPORT: report,
      },
    },
  );
  return {
    status: result.status,
    env: result.status === 0 ? (JSON.parse(result.stdout) as Record<string, string>) : {},
    stderr: result.stderr,
  };
}

describe("docker/libpq-env.mjs", () => {
  it("gives each part of the URL its variable", () => {
    expect(libpqEnv("postgres://lantern:s3cret@postgres:5432/lantern").env).toEqual({
      PGHOST: "postgres",
      PGPORT: "5432",
      PGUSER: "lantern",
      PGPASSWORD: "s3cret",
      PGDATABASE: "lantern",
    });
  });

  it("reads an IPv6 host and sslmode as the worker's backups do, and leaves out what libpq has no variable for", () => {
    expect(libpqEnv("postgresql://app@[::1]/e2e?sslmode=require&schema=public").env).toEqual({
      PGHOST: "::1",
      PGUSER: "app",
      PGDATABASE: "e2e",
      PGSSLMODE: "require",
    });
  });

  // The output is eval'd: a password that is shell syntax must arrive as written, and run nothing.
  it("decodes the password and quotes it, whatever it holds", () => {
    const dir = mkdtempSync(join(tmpdir(), "libpq-env-"));
    const password = `it's $(touch ran) \`touch ran\` ; "q" \\ %`;
    const result = libpqEnv(`postgres://u:${encodeURIComponent(password)}@h/db`, dir);
    expect(result.env.PGPASSWORD).toBe(password);
    expect(existsSync(join(dir, "ran"))).toBe(false);
  });

  // Bun prints an uncaught URL error with its input, which would put the password in the container's log.
  it("fails without printing the URL when it can't read it", () => {
    for (const url of ["s3cret is no url", "postgres://u:s3cret%zz@h/db"]) {
      const result = libpqEnv(url);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("DATABASE_URL isn't a postgres:// URL");
      expect(result.stderr).not.toContain("s3cret");
    }
  });
});

describe("docker/entrypoint.sh migrate", () => {
  /**
   * Runs the migrate role with stand-ins for psql (the database has tables) and pg_dump (writes a partial file, then
   * fails), each recording its arguments and the password it was given.
   *
   * @returns The exit status, what it printed, the backups folder's files, and the stand-ins' records.
   */
  function migrateWithFailingDump(): {
    status: number | null;
    stdout: string;
    stderr: string;
    backups: string[];
    calls: string;
  } {
    const dir = mkdtempSync(join(tmpdir(), "entrypoint-"));
    const bin = join(dir, "bin");
    const backups = join(dir, "data", "backups");
    mkdirSync(bin);
    mkdirSync(backups, { recursive: true });
    // Left by an earlier run whose container was killed mid-dump.
    writeFileSync(join(backups, "pre-migrate-20261101T000000Z.dump.partial"), "cut off");
    writeFileSync(join(backups, "pre-migrate-20261101T010000Z.dump"), "an earlier backup");
    // One line per call: psql's query spans several, so its arguments' line breaks become spaces.
    const record = [
      `args=$(printf '%s' "$*" | tr '\\n' ' ')`,
      `printf '%s args=%s password=%s\\n' "$(basename "$0")" "$args" "$PGPASSWORD" >> "$CALLS"`,
    ].join("\n");
    writeFileSync(join(bin, "psql"), `#!/bin/sh\n${record}\necho t\n`, { mode: 0o755 });
    writeFileSync(
      join(bin, "pg_dump"),
      `#!/bin/sh\n${record}\nfor arg; do case "$arg" in --file=*) echo partial > "\${arg#--file=}" ;; esac; done\nexit 1\n`,
      { mode: 0o755 },
    );
    // The entrypoint runs the helper with Bun; this runs it with whatever runs the tests.
    writeFileSync(join(bin, "bun"), `#!/bin/sh\nexec "$RUNTIME" "$@"\n`, { mode: 0o755 });
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    const result = spawnSync("sh", [ENTRYPOINT, "migrate"], {
      encoding: "utf8",
      env: {
        ...cleanEnv(),
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        APP_DATA_DIR: join(dir, "data"),
        DATABASE_URL: "postgres://lantern:s3cret@postgres:5432/lantern",
        RUNTIME: process.execPath,
        CALLS: calls,
      },
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      backups: readdirSync(backups).sort(),
      calls: readFileSync(calls, "utf8"),
    };
  }

  // As root, the entrypoint hands the data folder to the image's bun user and starts again as that user, which a test
  // machine needn't have; the test image and a developer's shell run unprivileged.
  it.skipIf(process.getuid?.() === 0)(
    "gives psql and pg_dump the password in their environment, never as an argument",
    () => {
      const { calls } = migrateWithFailingDump();
      const lines = calls.trim().split("\n");
      expect(lines.map((line) => line.split(" ")[0])).toEqual(["psql", "pg_dump"]);
      for (const line of lines) {
        expect(line).toMatch(/ password=s3cret$/);
        expect(line.replace(/ password=s3cret$/, "")).not.toContain("s3cret");
        expect(line).not.toContain("--dbname");
      }
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    "stops before migrating when the dump fails, and leaves no partial file",
    () => {
      const run = migrateWithFailingDump();
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain("the backup failed, so no migration ran");
      expect(run.stdout).not.toContain("applying pending migrations");
      expect(run.backups).toEqual(["pre-migrate-20261101T010000Z.dump"]);
    },
  );
});

// #1916: with --stay-up, migrate stays up, healthy, once it succeeds, so Arcane shows the project as running. A restart
// of the same container (a reboot) doesn't dump again, and a restart after a failure, which `restart: unless-stopped`
// makes, doesn't try again, so it never loops writing backups. Each start waits 2.5 s for the role to settle into
// idling, so each test is given room for two.
describe("docker/entrypoint.sh migrate --stay-up", () => {
  /**
   * A container's world: its data folder, its own /tmp state, and stand-ins for psql, pg_dump, and Prisma.
   *
   * @param options - How it goes.
   * @param options.dumpFails - Whether pg_dump fails, as a full disk would make it.
   * @returns Its `start`, which runs the role once as Docker would start or restart this container.
   */
  function container(options: { dumpFails?: boolean } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "entrypoint-stay-"));
    const bin = join(dir, "bin");
    const backups = join(dir, "data", "backups");
    const core = join(dir, "core");
    const state = join(dir, "state");
    mkdirSync(bin);
    mkdirSync(backups, { recursive: true });
    mkdirSync(core);
    const record = `printf '%s\\n' "$(basename "$0")" >> "$CALLS"`;
    writeFileSync(join(bin, "psql"), `#!/bin/sh\n${record}\necho t\n`, { mode: 0o755 });
    writeFileSync(
      join(bin, "pg_dump"),
      options.dumpFails === true
        ? `#!/bin/sh\n${record}\nexit 1\n`
        : `#!/bin/sh\n${record}\nfor arg; do case "$arg" in --file=*) echo dump > "\${arg#--file=}" ;; esac; done\n`,
      { mode: 0o755 },
    );
    // Prisma's migrate deploy is recorded and succeeds; anything else Bun runs is the libpq helper.
    writeFileSync(
      join(bin, "bun"),
      `#!/bin/sh\ncase "$1" in node_modules/.bin/prisma) printf 'prisma\\n' >> "$CALLS"; exit 0 ;; esac\nexec "$RUNTIME" "$@"\n`,
      { mode: 0o755 },
    );
    const calls = join(dir, "calls");
    /**
     * Starts the role once, as Docker would start or restart this container, and stops it after a moment.
     *
     * @returns The exit status, what it printed, and what the stand-ins were asked.
     */
    const start = () => {
      writeFileSync(calls, "");
      const result = spawnSync("sh", [ENTRYPOINT, "migrate", "--stay-up"], {
        encoding: "utf8",
        // Long enough to migrate and settle into idling; then a TERM, as `docker stop` sends.
        timeout: 2500,
        killSignal: "SIGTERM",
        env: {
          ...cleanEnv(),
          PATH: `${bin}:${process.env.PATH ?? ""}`,
          APP_DATA_DIR: join(dir, "data"),
          DATABASE_URL: "postgres://lantern:s3cret@postgres:5432/lantern",
          MIGRATE_CORE_DIR: core,
          MIGRATE_STATE_DIR: state,
          RUNTIME: process.execPath,
          CALLS: calls,
        },
      });
      return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        calls: readFileSync(calls, "utf8").trim().split("\n").filter(Boolean),
        dumps: readdirSync(backups).filter((name) => name.endsWith(".dump")),
        ready: existsSync(join(state, "ready")),
      };
    };
    return { start };
  }

  it.skipIf(process.getuid?.() === 0)(
    "backs up, migrates, then stays up and healthy until stopped",
    () => {
      const run = container().start();
      expect(run.calls).toEqual(["psql", "pg_dump", "prisma"]);
      expect(run.dumps).toHaveLength(1);
      expect(run.ready).toBe(true);
      expect(run.stdout).toContain("staying up");
      // Stopped by the TERM while idling, it ends cleanly.
      expect(run.status).toBe(0);
    },
    10_000,
  );

  it.skipIf(process.getuid?.() === 0)(
    "back after a restart, migrates again without another dump, and is healthy again",
    () => {
      const box = container();
      box.start();
      const again = box.start();
      expect(again.calls).toEqual(["psql", "prisma"]);
      expect(again.dumps).toHaveLength(1);
      expect(again.ready).toBe(true);
    },
    10_000,
  );

  it.skipIf(process.getuid?.() === 0)(
    "exits non-zero when the attempt fails, and is never healthy",
    () => {
      const run = container({ dumpFails: true }).start();
      expect(run.status).not.toBe(0);
      expect(run.status).not.toBeNull();
      expect(run.ready).toBe(false);
      expect(run.calls).not.toContain("prisma");
    },
    10_000,
  );

  it.skipIf(process.getuid?.() === 0)(
    "restarted after a failure, tries nothing again and idles unhealthy, so it can't loop writing backups",
    () => {
      const box = container({ dumpFails: true });
      box.start();
      const again = box.start();
      expect(again.calls).toEqual([]);
      expect(again.ready).toBe(false);
      expect(again.stderr).toContain("won't try again");
      // It idled until the TERM rather than exiting, so `restart: unless-stopped` has nothing to restart.
      expect(again.status).toBe(0);
    },
    10_000,
  );
});
