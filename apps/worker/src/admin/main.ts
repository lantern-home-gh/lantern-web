// main.ts: the lantern-admin entry point, bundled to dist/admin.mjs beside the worker and run by the image's
// lantern-admin launcher (docker/lantern-admin).

import { getDb } from "@app/core";
import { runAdmin } from "./cli";

const code = await runAdmin(process.argv.slice(2), {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
});
await getDb().$disconnect();
process.exitCode = code;
