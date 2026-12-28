// offline-cache.ts: reading the app's offline cache from a test, straight from IndexedDB.

import type { Page } from "@playwright/test";

/**
 * Whether the offline cache holds anything, or a given text. The cache is written at most once a second, so a test
 * that needs something saved waits for that text rather than for any write. Opening a database that doesn't exist
 * yet is aborted, so the check never creates Lantern's database without its store (which would leave the app unable
 * to make it).
 *
 * @param page - A page on the origin to check.
 * @param text - Text the saved cache must contain, such as an event's title; any saved cache will do without it.
 * @returns True when the cache key is there (and holds the text).
 */
export function cacheSaved(page: Page, text = ""): Promise<boolean> {
  return page.evaluate<boolean>(`new Promise((resolve) => {
    const request = indexedDB.open("lantern");
    request.onupgradeneeded = () => { request.transaction.abort(); };
    request.onerror = () => { resolve(false); };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("query-cache")) { db.close(); resolve(false); return; }
      const read = db.transaction("query-cache", "readonly").objectStore("query-cache").get("queries");
      read.onsuccess = () => {
        db.close();
        resolve(typeof read.result === "string" && read.result.includes(${JSON.stringify(text)}));
      };
      read.onerror = () => { db.close(); resolve(false); };
    };
  })`);
}
