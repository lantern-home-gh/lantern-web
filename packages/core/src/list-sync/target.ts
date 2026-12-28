// target.ts: what list sync needs of a service it mirrors lists into: its lists, a list's items, and adding,
// changing, and removing one, whatever the service's own API.

/** A list in the service, as Settings offers it. */
export interface RemoteList {
  readonly id: string;
  readonly name: string;
}

/** An item in a remote list: its id there, its text, and whether it is done. */
export interface RemoteItem {
  readonly id: string;
  readonly summary: string;
  readonly done: boolean;
}

/**
 * A service a list is mirrored into. Every call throws `UnavailableError` with a `LIST_SYNC_ERROR_CODES` code when the
 * service can't be reached, refuses the token, lacks the list, or answers something unreadable.
 */
export interface SyncTarget {
  /** The service's lists, for choosing one. */
  lists(): Promise<RemoteList[]>;
  /** A list's items, done ones too. */
  items(listId: string): Promise<RemoteItem[]>;
  /** Adds an item, not done, and gives its id, or null when the service doesn't say (Home Assistant). */
  add(listId: string, summary: string): Promise<string | null>;
  /** Renames an item and marks it done or not. */
  update(listId: string, id: string, change: Omit<RemoteItem, "id">): Promise<void>;
  /** Removes an item. */
  remove(listId: string, id: string): Promise<void>;
}
