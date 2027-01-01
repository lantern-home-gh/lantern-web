// disk-store.test.ts: the disk does what every file store must (store.contract.ts), and keeps uploads private.

import { mkdtemp, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diskPath, diskStore } from "./disk-store";
import { photoFolder, uploadName, type StoredName } from "./store";
import { itKeepsFiles } from "./store.contract";
import { brokenDataDir } from "./test-support";

const ID = "0190f3a0-1234-7abc-8def-0123456789ab";

/**
 * A data directory of its own.
 *
 * @returns The environment naming it.
 */
const dataDir = async () => ({
  APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-store-")),
});

describe("diskStore", () => {
  itKeepsFiles({
    empty: async () => diskStore(await dataDir()),
    broken: async () => diskStore(await brokenDataDir()),
  });

  it("PHO-8: keeps an upload readable by Lantern's own user only, with nothing partial left", async () => {
    const env = await dataDir();
    const name = uploadName(`${ID}.heic`);
    await diskStore(env).write(name, new Uint8Array(1));
    const file = diskPath(name, env);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect(await readdir(path.dirname(file))).toEqual([path.basename(file)]);
  });

  it("refuses a name outside its folder, or the whole folder", () => {
    const env = { APP_DATA_DIR: "/data" };
    // The names' own functions refuse these; this is the second check, for one made some other way.
    for (const name of ["photos/", "photos/../backups/x", "uploads/../photos/x", "/etc/passwd"]) {
      expect(() => diskPath(name as StoredName, env)).toThrow();
    }
  });
});

describe("stored names", () => {
  it.each(["../x.jpg", `${ID}.svg`, `${ID}.jpg.partial`, `${ID}.jpg/../../x`, ""])(
    "refuses %j as an upload's",
    (file) => {
      expect(() => uploadName(file)).toThrow();
    },
  );

  it.each(["", "..", ID.toUpperCase(), `${ID}/..`])("refuses %j as a photo's id", (id) => {
    expect(() => photoFolder(id)).toThrow();
  });
});
