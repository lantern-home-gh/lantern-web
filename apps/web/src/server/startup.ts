// startup.ts: what the web process does once when it starts (instrumentation.ts): make sure a setup token exists while
// setup is incomplete, and say where it is.

import { ensureSetupToken, getDb, type Logger, type SetupEnv } from "@app/core";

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
