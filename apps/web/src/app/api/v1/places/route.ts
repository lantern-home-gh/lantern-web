// route.ts: GET /api/v1/places?query=: place search through Open-Meteo for an admin, or for the setup wizard with the
// setup token while no household exists. Open-Meteo is called only here, only for this request.

import {
  ForbiddenError,
  UnauthenticatedError,
  can,
  getDb,
  getHouseholdIntl,
  householdExists,
  searchPlaces,
  verifySetupToken,
} from "@app/core";
import { placesQuerySchema, type PlacesResponse } from "@app/shared";
import { geocodingFetch } from "@/server/geocoding";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The header the setup wizard sends its token in; the wizard holds the token, the browser no session yet. */
const SETUP_TOKEN_HEADER = "x-setup-token";

export const GET = defineRoute<undefined, { query: string }>({
  method: "GET",
  auth: "public",
  query: placesQuerySchema,
  handler: async ({ request, principal, query }): Promise<PlacesResponse> => {
    const db = getDb();
    if (!can(principal, "settings.manage")) {
      // Before setup there is no admin yet: the token that lets someone set up lets them search, and only then.
      const offered = request.headers.get(SETUP_TOKEN_HEADER);
      if (offered === null) {
        if (principal.kind === "anonymous") throw new UnauthenticatedError("Sign in first.");
        throw new ForbiddenError("Only an admin can search for places.", "admin_only");
      }
      if ((await householdExists(db)) || !(await verifySetupToken(db, process.env, offered))) {
        throw new ForbiddenError("The setup token is wrong.", "setup_token_invalid");
      }
    }
    const { locale } = await getHouseholdIntl(db);
    const places = await searchPlaces(query.query, {
      fetch: geocodingFetch,
      language: locale.split("-")[0]?.toLowerCase() ?? "en",
    });
    return { places };
  },
});
