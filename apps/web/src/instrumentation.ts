// instrumentation.ts: Next.js's startup hook, run once when the server starts (not at build time).

/**
 * Runs the web process's startup tasks: the setup token announcement (server/startup.ts).
 *
 * Side effects: see `announceSetupToken`.
 */
export async function register(): Promise<void> {
  // The hook also runs for the Edge runtime during development; the tasks need Node.js and the database.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ announceSetupToken }, { logger }] = await Promise.all([
    import("./server/startup"),
    import("./server/logger"),
  ]);
  await announceSetupToken(logger);
}
