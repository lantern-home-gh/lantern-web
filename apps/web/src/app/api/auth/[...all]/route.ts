// route.ts: /api/auth/*, Better Auth's own endpoints (sign-in, sign-out, get-session, and so on), served by its
// handler. Not part of /api/v1: these answer in Better Auth's shapes, not problem+json.

import { getAuth } from "@app/core";
import { toNextJsHandler } from "better-auth/next-js";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

// The instance is created on the first request, not when the module loads: the build imports route modules without
// the runtime's settings.
const handlers = toNextJsHandler((request) => getAuth().handler(request));

/** Better Auth's GET endpoints, such as `/api/auth/get-session`. */
export const { GET } = handlers;
/** Better Auth's POST endpoints, such as `/api/auth/sign-in/email` and `/api/auth/sign-out`. */
export const { POST } = handlers;
