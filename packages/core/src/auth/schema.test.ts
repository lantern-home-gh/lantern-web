// schema.test.ts: Better Auth's own schema check passes against the generated Prisma client, so drift between
// prisma/schema/auth.prisma and Better Auth's model fails CI rather than the first sign-in after a deploy.

// Runs the CLI, which inspects the generated client without a database.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("auth check schema passes", { timeout: 90_000 }, () => {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const output = execFileSync("bun", ["run", "--silent", "auth:check"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  expect(output).toContain("Schema check passed");
});
