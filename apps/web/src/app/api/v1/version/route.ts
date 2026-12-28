// route.ts: GET /api/v1/version: this build's release and API version, so the mobile app can tell whether it fits.

import { API_VERSION, type VersionResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Answers with the release (`APP_VERSION`, baked in at build time) and the API's version. Public. */
export const GET = defineRoute({
  method: "GET",
  auth: "public",
  handler: (): Promise<VersionResponse> =>
    Promise.resolve({ version: process.env.APP_VERSION ?? "dev", api: API_VERSION }),
});
