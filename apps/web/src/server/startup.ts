// startup.ts: what the web process does once when it starts (instrumentation.ts): stop over a storage bucket that's only
// partly set, and make sure a setup token exists while setup is incomplete, and say where it is.

import { ensureSetupToken, getDb, getS3Settings, type Logger, type SetupEnv } from "@app/core";

/**
 * Stops the server when the storage bucket's settings can't be right. Running on, it would answer for photos it doesn't
 * know how to reach.
 *
 * NOTE: it ends the process itself. Next.js only logs an error thrown from `register`, goes on listening, and then fails
 * every request with it.
 *
 * @param log - The logger.
 * @param env - The environment, for APP_S3_*.
 * @param exit - Ends the process; a test's own doesn't.
 * Side effects: a line in the log in the settings' own words, which name variables and never a value; then it exits.
 */
export function checkSettings(
  log: Logger,
  env: Readonly<Record<string, string | undefined>> = process.env,
  exit: (code: number) => void = (code) => {
    process.exit(code);
  },
): void {
  try {
    getS3Settings(env);
  } catch (error) {
    log.fatal(error instanceof Error ? error.message : String(error));
    exit(1);
  }
}

/**
 * Logs the setup token, or that `APP_SETUP_TOKEN` is in use, while no household exists. Nothing is logged once
 * setup has run.
 *
 * @param log - The logger; defaults to the web logger. A warning, so it shows at every reasonable log level.
 * @param env - The settings; defaults to `process.env`.
 * @param db - The database client factory; defaults to the shared one.
 * Side effects: may insert the `setup_token` row; writes to the log. A failure (the database isn't reachable yet, or
 * the stored token was encrypted under another secret) is logged and swallowed, so the server still starts and its
 * health endpoints can say what is wrong.
 */
export async function announceSetupToken(
  log: Logger,
  env: SetupEnv = process.env,
  db = getDb,
): Promise<void> {
  try {
    const result = await ensureSetupToken(db(), env);
    if (result === null) return;
    if (result.source === "env") {
      log.warn("First-run setup is waiting. Open /setup and enter the token in APP_SETUP_TOKEN.");
    } else {
      // The token is meant to be read here (SPEC Section 10): the log is the operator's channel to it.
      log.warn(
        `First-run setup is waiting. Open /setup and enter this setup token: ${result.token}`,
      );
    }
  } catch (error) {
    log.error(
      { err: error },
      "Could not prepare the setup token; setup will refuse every token until this is fixed",
    );
  }
}
