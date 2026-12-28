// failure-reporter.ts: prints each failed test's errors the moment it fails, beside the list reporter, which prints
// them only in its end-of-run summary.

import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

/** The lines of a stack shown under its message: enough to find the line in the spec. */
const STACK_LINES = 6;

/**
 * Reports failures as they happen.
 *
 * NOTE: CI's E2E job can hit the runner's deadline before the run ends (#1508), and then the list reporter's summary,
 * the only place it prints a failure's error, never comes: the log names the failed tests and says nothing about why.
 */
export default class FailureReporter implements Reporter {
  /**
   * Prints a test's errors when it ends in a way it wasn't expected to.
   *
   * Side effects: writes to stdout.
   *
   * @param test - The test.
   * @param result - How this run of it went.
   */
  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === test.expectedStatus || result.status === "skipped") return;
    const lines = [`\n✘ ${test.titlePath().filter(Boolean).join(" › ")} (${result.status})`];
    for (const error of result.errors) {
      lines.push(error.message ?? error.value ?? "(no message)");
      const stack =
        error.stack?.split("\n").filter((line) => line.trimStart().startsWith("at ")) ?? [];
      lines.push(...stack.slice(0, STACK_LINES));
    }
    process.stdout.write(`${lines.join("\n")}\n\n`);
  }

  /**
   * The reporter prints nothing of its own between tests, so it doesn't need the list reporter's terminal.
   *
   * @returns False.
   */
  printsToStdio(): boolean {
    return false;
  }
}
