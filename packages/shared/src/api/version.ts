// version.ts: GET /api/v1/version: which Lantern this is, and which version of the API it speaks, for the mobile app.

// The app bundles a client built from one Lantern release and may meet a server older or newer than it. The API's
// version is what they agree on: its major changes only when something an older app relies on goes away, which
// /api/v1 avoids; its minor rises when the API gains something an app may need. An app built for 1.3 works with any
// 1.x server from 1.3 on, and says so in words otherwise.

import * as z from "zod";

/** The API this build speaks. Raise `minor` with each addition an app may use; `major` means a new /api/vN. */
export const API_VERSION = { major: 1, minor: 25 } as const;

/** Response of GET /version. */
export const versionResponseSchema = z.object({
  /** The release, as `X.Y.Z` or a prerelease `X.Y.Z-beta.N`, or `dev` or `<branch>-<sha>` for a build from a branch. */
  version: z.string(),
  api: z.object({ major: z.int().nonnegative(), minor: z.int().nonnegative() }),
});

export type VersionResponse = z.infer<typeof versionResponseSchema>;
