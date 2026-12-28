// logger.ts: structured JSON logging to stdout with pino, shared by the web server and the worker (SPEC Section 4.1).

import pino from "pino";

/** A pino logger. Pass objects first and the message second: `logger.info({ jobId }, "Job done")`. */
export type Logger = pino.Logger;

const LEVELS = new Set(["fatal", "error", "warn", "info", "debug", "trace"]);

/**
 * Creates the logger for one process, at the level in `APP_LOG_LEVEL`.
 *
 * @param name - The process or component, written into every line as `name`.
 * @returns A logger writing JSON lines to stdout.
 * @throws Error if `APP_LOG_LEVEL` is set to something other than a pino level, so a typo can't silence the logs.
 */
export function createLogger(name: string): Logger {
  const level = process.env.APP_LOG_LEVEL ?? "";
  if (level !== "" && !LEVELS.has(level)) {
    throw new Error(`APP_LOG_LEVEL must be one of ${[...LEVELS].join(", ")}; got "${level}".`);
  }
  return pino({ name, level: level === "" ? "info" : level });
}

/**
 * A logger that writes nothing, for a caller that reports in its own words (lantern-admin prints the demo login
 * itself rather than as a log line).
 *
 * @returns The logger.
 */
export function createSilentLogger(): Logger {
  return pino({ level: "silent" });
}
