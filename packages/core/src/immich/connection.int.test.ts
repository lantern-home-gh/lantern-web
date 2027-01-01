// connection.int.test.ts: reading Immich's connection for several pictures at the same moment.

import { expect, it } from "vitest";
import { getDb } from "../db";
import { connectedClient } from "./connection";

it("PHO-1: reads the connection for two pictures at the same moment", async () => {
  const db = getDb();
  // Prisma joins findUnique calls made in one moment into a query it refuses for a boolean key, so both threw (#2196).
  await expect(Promise.all([connectedClient(db), connectedClient(db)])).resolves.toEqual([
    null,
    null,
  ]);
});
