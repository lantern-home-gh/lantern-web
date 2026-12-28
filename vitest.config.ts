// vitest.config.ts: test runner configuration, one project per suite. Integration tests need Postgres (TEST_DATABASE_URL);
// scripts/check-in-docker.sh provides it.

import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const resolve = {
  alias: [
    // Server packages import `server-only`, which throws outside React Server Components; tests get an empty module.
    {
      find: "server-only",
      replacement: fileURLToPath(new URL("test/server-only.ts", import.meta.url)),
    },
    // The web app's "@/..." imports (apps/web/tsconfig.json), which Next.js resolves and Vitest doesn't.
    {
      find: /^@\/(.*)$/,
      replacement: `${fileURLToPath(new URL("apps/web/src/", import.meta.url))}$1`,
    },
  ],
};

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "tooling",
          include: ["scripts/**/*.test.ts", "test/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        resolve,
        test: {
          name: "unit",
          include: ["{apps,packages}/*/src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "**/*.int.test.ts"],
          environment: "node",
        },
      },
      {
        resolve,
        test: {
          name: "integration",
          include: ["{apps,packages}/*/src/**/*.int.test.ts"],
          environment: "node",
          // Builds the migrated template database once per run (test/integration/global-setup.ts).
          globalSetup: ["test/integration/global-setup.ts"],
          // Gives each test file its own copy of it (test/integration/setup.ts).
          setupFiles: ["test/integration/setup.ts"],
        },
      },
    ],
  },
});
