// health.ts: the readiness check behind /readyz: the database answers, and it has every migration this build expects.

import { getDb } from "./db";
import { createLogger } from "./logger";
import { MIGRATIONS } from "./generated/migrations";

/** How the database's migrations compare with this build. "unknown" means the database couldn't be asked. */
export type MigrationStatus = "ok" | "pending" | "failed" | "unknown";

/** The result of {@link checkReadiness}, which /readyz returns as its body. */
export interface Readiness {
  /** True when the database answered and has every migration in this build. */
  readonly ready: boolean;
  readonly database: "ok" | "unreachable";
  readonly migrations: MigrationStatus;
  /** Migrations in this build that the database hasn't applied. Empty unless `migrations` is "pending". */
  readonly pendingMigrations: readonly string[];
}

/** A row of Prisma's `_prisma_migrations` table, reduced to the columns the check reads. */
export interface AppliedMigration {
  readonly migration_name: string;
  readonly finished_at: Date | null;
  readonly rolled_back_at: Date | null;
}

/** How long the database gets to answer before it counts as unreachable, so a hung connection can't hang the probe. */
const TIMEOUT_MS = 3_000;

/**
 * Checks that the database answers and has every migration in this build applied.
 *
 * Side effects: two read queries through the shared client; logs the error when the database can't be reached. The
 * result never includes error details, because /readyz is public.
 *
 * @returns The readiness report. It never rejects: an unreachable database is reported, not thrown.
 */
export async function checkReadiness(): Promise<Readiness> {
  let applied: AppliedMigration[];
  try {
    applied = await withTimeout(readAppliedMigrations(), TIMEOUT_MS);
  } catch (error) {
    createLogger("health").error({ err: error }, "Readiness check: the database didn't answer.");
    return { ready: false, database: "unreachable", migrations: "unknown", pendingMigrations: [] };
  }
  const { status, pending } = compareMigrations(MIGRATIONS, applied);
  return { ready: status === "ok", database: "ok", migrations: status, pendingMigrations: pending };
}

/**
 * Compares the migrations in this build with the ones recorded in the database.
 *
 * Migrations the database has but this build doesn't (an older image started after a newer one migrated) don't affect
 * the result; the rollback runbook covers that case.
 *
 * @param expected - Migration names in this build.
 * @param applied - Rows of `_prisma_migrations`.
 * @returns "failed" if a migration failed or is still running, "pending" with the missing names if any are not
 *   applied, otherwise "ok".
 */
export function compareMigrations(
  expected: readonly string[],
  applied: readonly AppliedMigration[],
): { status: Exclude<MigrationStatus, "unknown">; pending: string[] } {
  // Prisma leaves both timestamps empty on a migration that failed or is still running. `migrate deploy` refuses to
  // continue until someone resolves it, so it counts as failed whatever else is applied.
  if (applied.some((row) => row.finished_at === null && row.rolled_back_at === null)) {
    return { status: "failed", pending: [] };
  }
  // A migration that was rolled back and applied again has two rows; only the finished one counts.
  const finished = new Set(
    applied
      .filter((row) => row.finished_at !== null && row.rolled_back_at === null)
      .map((row) => row.migration_name),
  );
  const pending = expected.filter((name) => !finished.has(name));
  return { status: pending.length > 0 ? "pending" : "ok", pending };
}

/**
 * Reads `_prisma_migrations`.
 *
 * @returns Its rows, or none if the database has never been migrated.
 * @throws Error if `DATABASE_URL` is unset or the database can't be queried.
 */
async function readAppliedMigrations(): Promise<AppliedMigration[]> {
  const db = getDb();
  const [table] = await db.$queryRaw<{ found: string | null }[]>`
    SELECT to_regclass('_prisma_migrations')::text AS found`;
  if (table?.found == null) return [];
  return db.$queryRaw<AppliedMigration[]>`
    SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
}

/**
 * Settles with the promise, or rejects once the time is up. The promise itself keeps running.
 *
 * @param promise - The work to wait for.
 * @param ms - The time limit in milliseconds.
 * @returns The promise's value.
 * @throws Error if the time runs out first, or whatever the promise rejects with.
 */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`No answer within ${String(ms)} ms.`));
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
