// storage.ts: a made-up storage usage for the E2E tests, served in place of Lantern's storage route in the browser, so
// the pictures don't depend on how full the test machine's disk is.

import type { BrowserContext } from "@playwright/test";

/**
 * A disk of 500 GB with some of it taken, and the household's default threshold of 90%.
 *
 * @param used - The share taken, in whole percent.
 * @returns What the storage route answers.
 */
export function storageAt(used: number): object {
  const totalBytes = 500_000_000_000;
  return {
    photos: [{ source: "recipe", count: 3, bytes: 1_200_000 }],
    backups: { count: 2, bytes: 8_000_000 },
    disk: { freeBytes: (totalBytes * (100 - used)) / 100, totalBytes, usedPercent: used },
    warningPercent: 90,
    warning: used >= 90,
  };
}

/** A disk well under the threshold: no warning in the top bar. */
export const STORAGE_OK = storageAt(40);

/**
 * Answers a context's requests for the storage route.
 *
 * @param context - The browser context.
 * @param answer - What the route answers.
 */
export async function serveStorage(context: BrowserContext, answer: object): Promise<void> {
  await context.route("**/api/v1/storage", (route) => route.fulfill({ json: answer }));
}
