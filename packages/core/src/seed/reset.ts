// reset.ts: "Reset to demo": empties every app table, logins included, and the stored files, and loads the demo
// household again, in the worker, so the new admin password lands in the worker log as on the first seed.

// Never in production.

import { rm } from "node:fs/promises";
import path from "node:path";
import { recordAudit } from "../audit";
import type { Db } from "../db";
import { getAppEnv } from "../env";
import { NotFoundError } from "../errors";
import { photoDirectory } from "../files/photos";
import { seedDemo, type SeedOptions, type SeedResult } from "./seed";

/** The worker queue the reset runs on. */
export const RESET_DEMO_QUEUE = "reset-demo";

/** Who asked for the reset, kept in the audit entry written after it (the rows themselves are gone). */
export interface ResetRequester {
  readonly userId: string | null;
  readonly memberId: string | null;
}

/**
 * Deletes all app data and Better Auth rows in one transaction, then seeds the demo household again.
 *
 * Every table in the `public` schema is emptied except Prisma's migration history: listing them from the catalogue
 * rather than by name means a table a later issue adds can't be forgotten. pg-boss's own schema is untouched, so
 * the job queue (this job included) carries on.
 *
 * @param db - The database.
 * @param options - The environment (`APP_ENV`), who asked, and what {@link seedDemo} takes.
 * @param options.env - The process environment.
 * @param options.requestedBy - The admin who asked, for the audit entry.
 * @returns The new demo household, with its new admin password.
 * @throws NotFoundError in production, where reset to demo doesn't exist.
 * Side effects: truncates every app table (sessions included, so everyone is signed out), deletes the photos, the
 * relatives' uploads, and the AI imports' files under APP_DATA_DIR, seeds (writing the demo's photos again), logs the
 * new credentials once, and records `household.reset` in the new audit log as the system.
 */
export async function resetToDemo(
  db: Db,
  options: SeedOptions & {
    readonly env: { readonly APP_ENV?: string | undefined };
    readonly requestedBy: ResetRequester;
  },
): Promise<SeedResult> {
  if (getAppEnv(options.env.APP_ENV) === "prod") {
    throw new NotFoundError("Reset to demo doesn't exist in production.");
  }
  await db.$transaction(async (tx) => {
    const tables = await tx.$queryRaw<{ name: string }[]>`
      SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length === 0) return;
    // Names from the catalogue, quoted as identifiers; TRUNCATE takes no parameters.
    const list = tables.map(({ name }) => `"public"."${name.replaceAll('"', '""')}"`).join(", ");
    await tx.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
  });
  // The rows that named these files are gone, so the files go too: the photos (the seed draws the demo's again), the
  // uploads waiting for an adult, and the files AI imports were to read. Backups stay, since they're the way back.
  const data = options.env.APP_DATA_DIR ?? "/data";
  for (const directory of [
    photoDirectory(options.env),
    path.join(data, "uploads"),
    path.join(data, "imports"),
  ]) {
    await rm(directory, { recursive: true, force: true });
  }
  const result = await seedDemo(db, options);
  await db.$transaction((tx) =>
    recordAudit(tx, {
      principal: "system",
      action: "household.reset",
      entity: "household",
      entityId: result.householdId,
      diff: { requestedBy: { ...options.requestedBy } },
    }),
  );
  return result;
}
