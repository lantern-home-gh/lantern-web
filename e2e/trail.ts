// trail.ts: a timed record of what a page asked the API for and heard, its console errors, and its navigations, for
// tests whose failures depend on timing (#289).

// It is printed, and attached to the report, only when a test fails, since CI keeps the log but no trace.

import type { Page, TestInfo } from "@playwright/test";

/** A page's trail. */
export interface Trail {
  /** Adds a line of the test's own, such as the moment it cut the network. */
  mark(label: string): void;
  /** Prints the trail and attaches it to the test; call it when the test fails. */
  report(): Promise<void>;
}

/**
 * Starts recording a page's trail.
 *
 * @param page - The page.
 * @param testInfo - The running test, for the attachment.
 * @returns The trail.
 */
export function recordTrail(page: Page, testInfo: TestInfo): Trail {
  const started = Date.now();
  const lines: string[] = [];
  const add = (text: string) => {
    lines.push(`${String(Date.now() - started).padStart(7)} ms  ${text}`);
  };
  const api = (url: string) => {
    const { pathname } = new URL(url);
    return pathname.startsWith("/api/") ? pathname : null;
  };
  page.on("response", (response) => {
    const path = api(response.url());
    if (path !== null) {
      add(
        `${String(response.status())} ${response.request().method()} ${path} (${response.request().resourceType()})`,
      );
    }
  });
  page.on("requestfailed", (request) => {
    const path = api(request.url());
    if (path !== null) {
      add(
        `failed ${request.method()} ${path} (${request.resourceType()}): ${request.failure()?.errorText ?? ""}`,
      );
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      add(`console ${message.type()}: ${message.text().slice(0, 200)}`);
    }
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) add(`navigated to ${frame.url()}`);
  });
  return {
    mark: (label) => {
      add(`--- ${label}`);
    },
    report: async () => {
      const body = lines.join("\n");
      console.log(`Trail of ${testInfo.title}:\n${body}`);
      await testInfo.attach("trail", { body, contentType: "text/plain" });
    },
  };
}
