// index.ts: the inbox module's public surface: the household's mailbox connection, processing a message, and the log.

export {
  connectInbox,
  disconnectInbox,
  getInboxConnection,
  type InboxDependencies,
} from "./connection";
export { INBOX_PAGE_SIZE, listInboxMessages } from "./messages";
export {
  allowedSenders,
  logOversizedMessage,
  MAX_MESSAGE_BYTES,
  processMessage,
  type ApplyCalendar,
  type MessageSource,
  type ProcessDependencies,
} from "./process";
export {
  backoffMs,
  checkMailboxOnce,
  IDLE_MS,
  InboxWatcher,
  POLL_MS,
  type WatcherDependencies,
} from "./watcher";
