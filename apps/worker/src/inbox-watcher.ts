// inbox-watcher.ts: starts the inbox watcher beside the job runner, with a LISTEN connection of its own for the inbox
// notices that make it reconnect, and stops both when the worker stops.

import { ChangeListener, InboxWatcher, getDb, type Logger } from "@app/core";

/** The running watcher. */
export interface RunningInboxWatcher {
  /** Stops the watcher and closes its connections, so the process can exit. */
  stop(): Promise<void>;
}

/**
 * Starts the watcher (EML-1): it reads the saved mailbox, if any, and is poked by every inbox notice (a mailbox saved
 * or removed) and after any notices the LISTEN connection missed.
 *
 * Side effects: a LISTEN connection to Postgres, and the watcher's IMAP session while a mailbox is connected.
 *
 * @param connectionString - The database, for the LISTEN connection.
 * @param logger - The worker's logger.
 * @returns The running watcher.
 */
export function startInboxWatcher(connectionString: string, logger: Logger): RunningInboxWatcher {
  const watcher = new InboxWatcher(getDb(), logger);
  const listener = new ChangeListener({ connectionString, logger });
  const unsubscribe = listener.subscribe({
    onChange: (notice) => {
      if (notice.entities.includes("inbox")) void watcher.poke();
    },
    onReset: () => {
      void watcher.poke();
    },
  });
  watcher.start();
  logger.info("Inbox watcher started");
  return {
    async stop() {
      unsubscribe();
      await Promise.all([watcher.stop(), listener.stop()]);
    },
  };
}
