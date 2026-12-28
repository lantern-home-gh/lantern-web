// backups.ts: database backups: a pg_dump of everything into the data directory's backups/ folder, nightly at 03:00
// household time and on an admin's request, kept for 14 days by default; listed for Settings.

// The worker runs them, since it has pg_dump; docs/guide/restore.md restores one.

import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { chmod, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { Temporal, nowInstant } from "@app/shared";
import { recordAudit } from "../audit";
import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** A backup file, as Settings lists it. */
export interface BackupFile {
  readonly name: string;
  readonly bytes: number;
  readonly createdAt: Temporal.Instant;
  /** `backup`: nightly or on request. `pre-migrate`: the migrate role's dump before applying migrations (OPS-5). */
  readonly kind: "backup" | "pre-migrate";
}

/** Runs pg_dump; injectable so a test can stand in for it. */
export type DumpFunction = (databaseUrl: string, file: string) => Promise<void>;

/** The hour (household time) the nightly backup runs, before anyone is up. */
export const NIGHTLY_HOUR = 3;

/**
 * Where backups go: `backups/` under APP_DATA_DIR (default /data), the directory the migrate role also dumps into.
 *
 * @param env - The environment.
 * @returns The directory.
 */
export function backupDirectory(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return path.join(env.APP_DATA_DIR ?? "/data", "backups");
}

/** How backups are pruned: the newest few kept whatever their age, or every one younger than some days. */
export type BackupRetention =
  | { readonly kind: "count"; readonly keep: number }
  | { readonly kind: "days"; readonly days: number };

/** How many backups are kept by default (docs/decisions/1733-keep-three-backups.md). */
export const DEFAULT_BACKUPS_KEPT = 3;

/**
 * How backups are pruned. `APP_BACKUP_RETENTION_DAYS`, when an install sets it, keeps its days (at least 1), so a
 * household that chose 30 days isn't cut to three; otherwise the newest `APP_BACKUP_KEEP` are kept (3 by default, at
 * least 1).
 *
 * @param env - The environment.
 * @returns The retention.
 */
export function backupRetention(
  env: Readonly<Record<string, string | undefined>> = process.env,
): BackupRetention {
  const days = Number.parseInt(env.APP_BACKUP_RETENTION_DAYS ?? "", 10);
  if (Number.isFinite(days) && days >= 1) return { kind: "days", days };
  const keep = Number.parseInt(env.APP_BACKUP_KEEP ?? "", 10);
  return { kind: "count", keep: Number.isFinite(keep) && keep >= 1 ? keep : DEFAULT_BACKUPS_KEPT };
}

/**
 * Dumps the database into the backups directory: `lantern-<instant>.dump`, pg_dump's custom format (compressed, and
 * pg_restore can restore all of it or chosen tables). Written under a temporary name and renamed when complete, so an
 * interrupted dump never looks like a usable backup; readable by its owner only, since it holds everything.
 *
 * @param options - The database, directory, time, and dump function.
 * @param options.databaseUrl - The database to dump.
 * @param options.directory - Where the file goes; created if missing.
 * @param options.now - The time, for the name.
 * @param options.dump - Runs pg_dump; the real one by default.
 * @returns The new file.
 * @throws Error when pg_dump fails; no file is left behind.
 * Side effects: writes the dump file.
 */
export async function runBackup(options: {
  readonly databaseUrl: string;
  readonly directory: string;
  readonly now?: Temporal.Instant;
  readonly dump?: DumpFunction;
}): Promise<BackupFile> {
  const now = options.now ?? nowInstant();
  await mkdir(options.directory, { recursive: true, mode: 0o700 });
  const name = `lantern-${now.toString({ smallestUnit: "second" }).replaceAll(":", "-")}.dump`;
  const final = path.join(options.directory, name);
  const partial = `${final}.partial`;
  try {
    await (options.dump ?? pgDump)(options.databaseUrl, partial);
    await chmod(partial, 0o600);
    await rename(partial, final);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  return { name, bytes: (await stat(final)).size, createdAt: now, kind: "backup" };
}

/**
 * The backups in the directory, newest first; a missing directory has none.
 *
 * @param directory - The backups directory.
 * @returns The files, with when each was made (from its name, else its modification time).
 */
export async function listBackups(directory: string): Promise<BackupFile[]> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return [];
  }
  const files: BackupFile[] = [];
  for (const name of names) {
    const kind = kindOf(name);
    if (kind === null) continue;
    const info = await stat(path.join(directory, name));
    const createdAt =
      instantOf(name) ?? Temporal.Instant.fromEpochMilliseconds(Math.trunc(info.mtimeMs));
    files.push({ name, bytes: info.size, createdAt, kind });
  }
  return files.sort((a, b) => Temporal.Instant.compare(b.createdAt, a.createdAt));
}

/**
 * Deletes backups past the retention, nightly, on-request, and pre-migrate ones alike: beyond the newest few, or older
 * than the days. Either way the newest is always kept, so a clock that jumps ahead can't leave the household with
 * none.
 *
 * @param directory - The backups directory.
 * @param now - The current time.
 * @param retention - How many to keep, or for how many days.
 * @returns The names deleted.
 * Side effects: deletes files.
 */
export async function pruneBackups(
  directory: string,
  now: Temporal.Instant,
  retention: BackupRetention,
): Promise<string[]> {
  const [newest, ...older] = await listBackups(directory);
  if (newest === undefined) return [];
  let expired: BackupFile[];
  if (retention.kind === "count") {
    // Newest first, so everything after the first `keep` goes; the newest is the first of them.
    expired = older.slice(Math.max(retention.keep, 1) - 1);
  } else {
    const cutoff = now.subtract({ hours: retention.days * 24 });
    expired = older.filter((file) => Temporal.Instant.compare(file.createdAt, cutoff) < 0);
  }
  for (const file of expired) await rm(path.join(directory, file.name), { force: true });
  return expired.map((file) => file.name);
}

/**
 * Whether the nightly backup is due: it is past 03:00 in the household's zone today, and no backup has been made
 * since. The worker asks every 15 minutes, so a worker that was down at 03:00 backs up when it comes back, and a
 * change of time zone takes effect the next night without rescheduling anything.
 *
 * @param now - The current time.
 * @param timeZone - The household's zone.
 * @param latest - When the newest backup was made, or `null` for none.
 * @returns True when a backup should run now.
 */
export function isBackupDue(
  now: Temporal.Instant,
  timeZone: string,
  latest: Temporal.Instant | null,
): boolean {
  const local = now.toZonedDateTimeISO(timeZone);
  // On a day when 03:00 doesn't exist (a DST gap), Temporal moves it to the next valid time.
  const tonight = local
    .toPlainDate()
    .toZonedDateTime({ timeZone, plainTime: { hour: NIGHTLY_HOUR } })
    .toInstant();
  if (Temporal.Instant.compare(now, tonight) < 0) return false;
  return latest === null || Temporal.Instant.compare(latest, tonight) < 0;
}

/**
 * The kind of a backup file, or `null` for anything else (a partial dump, another file).
 *
 * @param name - The file name.
 * @returns The kind.
 */
function kindOf(name: string): BackupFile["kind"] | null {
  if (!name.endsWith(".dump")) return null;
  if (name.startsWith("lantern-")) return "backup";
  if (name.startsWith("pre-migrate-")) return "pre-migrate";
  return null;
}

/**
 * When a backup was made, from its name: `lantern-2026-10-17T07-00-00Z.dump` (runBackup) or
 * `pre-migrate-20261017T070000Z.dump` (docker/entrypoint.sh).
 *
 * @param name - The file name.
 * @returns The instant, or `null` when the name doesn't say.
 */
function instantOf(name: string): Temporal.Instant | null {
  const match = /(\d{4})-?(\d{2})-?(\d{2})T(\d{2})[-:]?(\d{2})[-:]?(\d{2})Z\.dump$/.exec(name);
  if (match === null) return null;
  const [, year, month, day, hour, minute, second] = match;
  try {
    return Temporal.Instant.from(
      `${year ?? ""}-${month ?? ""}-${day ?? ""}T${hour ?? ""}:${minute ?? ""}:${second ?? ""}Z`,
    );
  } catch {
    return null;
  }
}

/**
 * Runs pg_dump into a file.
 *
 * @param databaseUrl - The database.
 * @param file - The output file.
 * @returns Resolves when pg_dump exits 0.
 * @throws Error with pg_dump's message otherwise, or when it can't be started.
 */
function pgDump(databaseUrl: string, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // The connection goes in libpq's environment variables rather than on the command line, where `ps` would show
    // the password.
    const child = spawn("pg_dump", ["--format=custom", `--file=${file}`], {
      env: { ...process.env, ...libpqEnvironment(databaseUrl) },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`pg_dump exited ${String(code)}: ${stderr.trim()}`));
    });
  });
}

/**
 * A postgres:// URL as libpq's environment variables.
 *
 * @param databaseUrl - The URL.
 * @returns PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, and PGSSLMODE when the URL has them.
 */
export function libpqEnvironment(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  const env: Record<string, string> = {};
  if (url.hostname !== "") env.PGHOST = url.hostname.replace(/^\[|\]$/g, "");
  if (url.port !== "") env.PGPORT = url.port;
  if (url.username !== "") env.PGUSER = decodeURIComponent(url.username);
  if (url.password !== "") env.PGPASSWORD = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (database !== "") env.PGDATABASE = database;
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode !== null) env.PGSSLMODE = sslmode;
  return env;
}

/**
 * Makes a backup now and prunes what is past retention: what the nightly job and "Back up now" both do.
 *
 * @param options - The database URL and directory; the environment's by default.
 * @param options.databaseUrl - The database to dump.
 * @param options.directory - The backups directory.
 * @returns The new file and the names pruned.
 * @throws Error when pg_dump fails.
 * Side effects: writes a dump and deletes expired ones.
 */
export async function backupAndPrune(
  options: { readonly databaseUrl?: string; readonly directory?: string } = {},
): Promise<{ file: BackupFile; pruned: string[] }> {
  const directory = options.directory ?? backupDirectory();
  const file = await runBackup({
    databaseUrl: options.databaseUrl ?? process.env.DATABASE_URL ?? "",
    directory,
  });
  const pruned = await pruneBackups(directory, nowInstant(), backupRetention());
  return { file, pruned };
}

/**
 * Whether tonight's backup is due, from the newest backup in the directory and the household's zone.
 *
 * @param db - The database, for the household's zone.
 * @param directory - The backups directory.
 * @returns True when the nightly backup should run now.
 */
export async function nightlyBackupDue(
  db: Db,
  directory: string = backupDirectory(),
): Promise<boolean> {
  const latest = (await listBackups(directory)).find((file) => file.kind === "backup");
  const { timeZone } = await getHouseholdIntl(db);
  return isBackupDue(nowInstant(), timeZone, latest?.createdAt ?? null);
}

/** A backup opened for download. */
export interface OpenedBackup {
  readonly name: string;
  readonly bytes: number;
  /** The file's bytes, read as the download takes them. */
  readonly stream: ReadableStream<Uint8Array>;
}

/**
 * Opens one of the listed backups for an admin to download, so a household can keep a copy or move to an install of
 * its own (HOST-2, docs/guide/restore.md).
 *
 * The name must be one `listBackups` lists, a plain file name of a backup kind, so no path can reach outside the
 * backups directory.
 *
 * @param db - The database client, for the audit entry.
 * @param principal - Who asks; a signed-in admin only (`household.export`), never a display, even with a PIN.
 * @param directory - The backups directory.
 * @param name - The backup's file name.
 * @returns Its name, size, and bytes.
 * @throws ForbiddenError `admin_only` for anyone else signed in, and `forbidden` for any display; NotFoundError for a name that isn't a listed backup.
 * Side effects: reads the file; writes `audit_log` (`backup.download`).
 */
export async function openBackup(
  db: Db,
  principal: Principal,
  directory: string,
  name: string,
): Promise<OpenedBackup> {
  authorize(principal, "household.export");
  const listed = (await listBackups(directory)).find((backup) => backup.name === name);
  if (listed === undefined || path.basename(name) !== name) {
    throw new NotFoundError("There is no such backup.");
  }
  await db.$transaction((tx) =>
    recordAudit(tx, { principal, action: "backup.download", entity: "backup", entityId: name }),
  );
  return {
    name,
    bytes: listed.bytes,
    stream: Readable.toWeb(
      createReadStream(path.join(directory, name)),
    ) as ReadableStream<Uint8Array>,
  };
}
