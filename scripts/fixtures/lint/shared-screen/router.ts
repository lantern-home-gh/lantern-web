// router.ts: stands in for the app's router in the shared-screen lint fixture, so the import is typed.

/**
 * An app path.
 *
 * @param tab - The tab.
 * @returns Its path.
 */
export function appPath(tab: string): string {
  return `/app/${tab}`;
}
