// auth.config.ts: the configuration the `auth` CLI reads (`auth generate`, `auth check`). It builds the same instance
// the app uses, on a client that never connects: the CLI only inspects the options and the schema.

import { createAuth } from "./src/auth/auth";
import { createDb } from "./src/db";

export const auth = createAuth(createDb("postgresql://cli:cli@localhost:5432/cli"), {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "cli-only-not-a-secret-0000000000000000",
});
