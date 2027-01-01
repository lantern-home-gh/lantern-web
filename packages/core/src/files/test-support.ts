// test-support.ts: a data directory whose photo files can't be got at, for tests of what a fault must not be taken for.

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Makes a data directory with a file where one of its folders goes, so every call about the folder's files fails with
 * ENOTDIR. File modes wouldn't do: tests run as root in Docker, whom none stops.
 *
 * @param area - The folder.
 * @returns The environment naming it.
 *
 * Side effects: creates the directory, in the system's temporary one.
 */
export async function brokenDataDir(
  area: "photos" | "uploads" = "photos",
): Promise<{ APP_DATA_DIR: string }> {
  const directory = await mkdtemp(path.join(tmpdir(), "lantern-broken-"));
  await writeFile(path.join(directory, area), "");
  return { APP_DATA_DIR: directory };
}
