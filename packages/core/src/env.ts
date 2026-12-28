// env.ts: which environment this process runs in: prod, dev, or local. Non-production environments show a banner, load
// demo data, and serve the components gallery; production does none of that.

// Whether the install is a kiosk (KIOSK_MODE), which opens the wall display at / instead of the desktop app, and how
// many database connections each pool may open (APP_DB_POOL_SIZE).

/** The environments in `.env.example`. */
export type AppEnv = "prod" | "dev" | "local";

const APP_ENVS: readonly AppEnv[] = ["prod", "dev", "local"];

/**
 * Reads `APP_ENV`.
 *
 * @param value - The raw value; defaults to `process.env.APP_ENV`.
 * @returns The environment; `prod` when unset, so a forgotten variable never turns on development features.
 * @throws Error for any other value, so a typo such as `production` can't silently mean `prod`.
 */
export function getAppEnv(value: string | undefined = process.env.APP_ENV): AppEnv {
  if (value === undefined || value === "") return "prod";
  if ((APP_ENVS as readonly string[]).includes(value)) return value as AppEnv;
  throw new Error(`APP_ENV must be one of ${APP_ENVS.join(", ")}; got "${value}".`);
}

const KIOSK_ON = ["1", "true", "yes", "on"];
const KIOSK_OFF = ["", "0", "false", "no", "off"];

/**
 * Reads `KIOSK_MODE`: whether this install is a kiosk, the Skylight-style touch product, whose `/` opens the wall
 * display. Without it Lantern is the desktop app, and displays paired from it still run the wall display at /display.
 *
 * @param value - The raw value; defaults to `process.env.KIOSK_MODE`.
 * @returns True for 1, true, yes, or on (any case); false when unset or 0, false, no, or off.
 * @throws Error for any other value, so a typo can't silently pick one.
 */
export function isKioskMode(value: string | undefined = process.env.KIOSK_MODE): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  if (KIOSK_ON.includes(normalized)) return true;
  if (KIOSK_OFF.includes(normalized)) return false;
  throw new Error(`KIOSK_MODE must be 1, true, yes, or on (or unset); got "${value ?? ""}".`);
}

/**
 * Connections in each pool when `APP_DB_POOL_SIZE` is unset: node-postgres's default, the size every pool had before
 * the setting (docs/decisions/1340-keyed-writes-outside-a-transaction.md, docs/decisions/1715-db-pool-size.md).
 */
export const DEFAULT_DB_POOL_SIZE = 10;

/**
 * Reads `APP_DB_POOL_SIZE`: how many connections each of a process's pools may open, Prisma's and pg-boss's alike. A
 * household on a shared PostgreSQL server (HOST-2) runs with a small one, so many households fit under the server's
 * `max_connections`.
 *
 * @param value - The raw value; defaults to `process.env.APP_DB_POOL_SIZE`.
 * @returns The size: {@link DEFAULT_DB_POOL_SIZE} when unset or empty.
 * @throws Error for anything but a positive whole number, so a typo can't leave a pool unbounded or unable to connect.
 */
export function getDbPoolSize(value: string | undefined = process.env.APP_DB_POOL_SIZE): number {
  const trimmed = (value ?? "").trim();
  if (trimmed === "") return DEFAULT_DB_POOL_SIZE;
  // Digits only: Number.parseInt would read "2.5" or "3 connections" as a number.
  const size = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isSafeInteger(size) || size < 1) {
    throw new Error(
      `APP_DB_POOL_SIZE must be a whole number of connections, 1 or more; got "${value ?? ""}".`,
    );
  }
  return size;
}
