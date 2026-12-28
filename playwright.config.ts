// playwright.config.ts: end-to-end tests (e2e/) in a real browser, against the runtime image's web role.
// Run them in the test stack: scripts/check-in-docker.sh e2e.

import { defineConfig, devices } from "@playwright/test";

// The browser server in the test stack (docker-compose.test.yml). Without one, Playwright launches local browsers.
const wsEndpoint = process.env.PLAYWRIGHT_WS_ENDPOINT;
// The test stack's web service, which the browsers reach over the stack's network. The default suits a stack started
// from docker-compose.yml on this machine.
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
// Accessibility runs only when asked (E2E_A11Y=1, `bun run e2e:a11y`), never in CI: its project, and the axe checks
// inside other specs (e2e/a11y-mode.ts), are left out otherwise (docs/decisions/1524-axe-ad-hoc.md).
const axe = process.env.E2E_A11Y === "1";

export default defineConfig({
  testDir: "e2e",
  // A test.only left in by mistake would silently skip every other test.
  forbidOnly: true,
  workers: 1,
  // The list reporter, and failure-reporter.ts printing each failure's errors as it happens: a run cut off by the CI
  // job's deadline never reaches the list reporter's summary, where its errors are.
  reporter: [["list"], ["./e2e/failure-reporter.ts"]],
  use: {
    baseURL,
    // Against the remote browser server, the browser's localhost is routed to the test process, where
    // e2e/local-origin.ts gives the app a secure origin for the service worker test (pwa.spec.ts).
    ...(wsEndpoint === undefined
      ? {}
      : { connectOptions: { wsEndpoint, exposeNetwork: "<loopback>" } }),
    trace: "retain-on-failure",
    // The stack serves plain HTTP from a host that isn't localhost, so every page would show the HTTPS notice
    // (SET-5). Tests start with it acknowledged, as a person would have; the notice is unit-tested (insecure-context.test.ts).
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(baseURL).origin,
          localStorage: [{ name: "lantern.insecure-context-acknowledged", value: "1" }],
        },
      ],
    },
  },
  projects: [
    // First-run setup through the wizard, from the empty database (e2e/setup.setup.ts). The others depend on it:
    // without a household every page redirects to /setup, and the sign-in tests need the admin it creates.
    { name: "setup", testMatch: /.*\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    // Axe on every screen (e2e/accessibility.spec.ts), when asked, right after setup: it seeds a fixed week and expects
    // the household as setup left it, before the other tests change its clock, its members, and its displays.
    ...(axe
      ? [
          {
            name: "accessibility",
            testMatch: /accessibility\.spec\.ts/,
            dependencies: ["setup"],
            use: { ...devices["Desktop Chrome"] },
          },
        ]
      : []),
    {
      name: "chromium",
      testIgnore: [/.*\.setup\.ts/, /accessibility\.spec\.ts/],
      dependencies: axe ? ["setup", "accessibility"] : ["setup"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
