// instrumentation.ts: Next.js's startup hook, run once when the server starts (not at build time).

/**
 * Runs the web process's startup tasks: the settings' check, the setup token announcement (server/startup.ts), and the
 * storage bucket's check, which the server doesn't wait for, since a silent bucket takes seconds to give up on.
 *
 * Side effects: see `checkSettings`, `announceSetupToken`, and `checkBucket`.
 */
export async function register(): Promise<void> {
  // The hook also runs for the Edge runtime during development; the tasks need Node.js and the database.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ announceSetupToken, checkSettings }, { logger }, { checkBucket, getDb }] =
    await Promise.all([import("./server/startup"), import("./server/logger"), import("@app/core")]);
  checkSettings(logger);
  void checkBucket(getDb, "start-web", logger);
  await announceSetupToken(logger);
}
