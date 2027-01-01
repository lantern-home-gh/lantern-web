// env.ts: which environment this process runs in: prod, dev, or local. Non-production environments show a banner, load
// demo data, and serve the components gallery; production does none of that.

// Whether the install is a kiosk (KIOSK_MODE), which opens the wall display at / instead of the desktop app, and how
// many database connections each pool may open (APP_DB_POOL_SIZE). Also the bucket uploaded photos go in, when there is
// one (APP_S3_*).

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

/** An S3-compatible bucket for the photos people upload, and the key that opens it (docs/integrations/s3.md). */
export interface S3Settings {
  /** The service's address, such as `https://<account>.r2.cloudflarestorage.com`, without a slash at its end. */
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** `auto`, which is R2's, when unset. */
  readonly region: string;
  /** What this install's keys start with, a slash at its end; empty when unset. */
  readonly prefix: string;
}

/** What each `APP_S3_*` variable may hold, in the words of its error. */
const S3_RULES: Readonly<Record<keyof S3Settings, readonly [string, RegExp, string]>> = {
  endpoint: [
    "APP_S3_ENDPOINT",
    /^https?:\/\/[^\s/?#@]+$/i,
    "the service's address, starting with http:// or https://, without the bucket's name or any other path",
  ],
  bucket: [
    "APP_S3_BUCKET",
    /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
    "the bucket's name: 3 to 63 lowercase letters, digits, hyphens, and dots",
  ],
  // It goes in a header, where a comma or a slash would end it.
  accessKeyId: [
    "APP_S3_ACCESS_KEY_ID",
    /^[\w+=.@-]+$/,
    "the access key's id, as the service gave it",
  ],
  secretAccessKey: [
    "APP_S3_SECRET_ACCESS_KEY",
    /^[!-~]+$/,
    "the secret access key, as the service gave it",
  ],
  region: ["APP_S3_REGION", /^[\w-]*$/, "the bucket's region, such as auto or us-east-1"],
  // `deleted/` at the bucket's root is emptied by the bucket's own rule (#2156), so no install may live in it.
  prefix: [
    "APP_S3_PREFIX",
    /^(?!deleted(?:\/|$))(?:[\w-][\w.-]*(?:\/[\w-][\w.-]*)*)?$/,
    "a folder's name of letters, digits, hyphens, dots, and slashes, other than deleted",
  ],
};

/**
 * Reads `APP_S3_*`: the bucket uploaded photos go in, if this install has one. The endpoint, the bucket, and the key's
 * two halves are set together or not at all.
 *
 * @param env - The variables; `process.env` by default.
 * @returns The settings, or null with none of those four set.
 * @throws Error naming the variables that are missing, or the one that can't be right. It never repeats a value, since
 *   a secret may have been pasted into the wrong variable.
 */
export function getS3Settings(
  env: Readonly<Record<string, string | undefined>> = process.env,
): S3Settings | null {
  const read = (field: keyof S3Settings) => (env[S3_RULES[field][0]] ?? "").trim();
  const required = ["endpoint", "bucket", "accessKeyId", "secretAccessKey"] as const;
  const missing = required.filter((field) => read(field) === "");
  if (missing.length === required.length) return null;
  if (missing.length > 0) {
    const names = missing.map((field) => S3_RULES[field][0]).join(", ");
    throw new Error(`The storage bucket is only partly set up. Set ${names} too, or none of them.`);
  }
  const settings = {
    endpoint: read("endpoint").replace(/\/+$/, ""),
    bucket: read("bucket"),
    accessKeyId: read("accessKeyId"),
    secretAccessKey: read("secretAccessKey"),
    region: read("region"),
    prefix: read("prefix").replace(/^\/+|\/+$/g, ""),
  };
  for (const [field, [name, pattern, rule]] of Object.entries(S3_RULES)) {
    if (!pattern.test(settings[field as keyof S3Settings])) {
      throw new Error(`${name} must be ${rule}.`);
    }
  }
  if (!URL.canParse(settings.endpoint)) throw new Error(`APP_S3_ENDPOINT isn't an address.`);
  return {
    ...settings,
    region: settings.region === "" ? "auto" : settings.region,
    prefix: settings.prefix === "" ? "" : `${settings.prefix}/`,
  };
}
