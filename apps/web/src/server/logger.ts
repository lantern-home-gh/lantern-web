// logger.ts: the web process's logger, shared by route handlers and server components.

import { createLogger } from "@app/core";

/** JSON lines to stdout, named `web`, at `APP_LOG_LEVEL`. */
export const logger = createLogger("web");
