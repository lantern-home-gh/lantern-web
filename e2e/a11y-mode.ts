// a11y-mode.ts: whether this run checks accessibility with axe, which runs only when asked, never in CI's E2E run
// (docs/decisions/1524-axe-ad-hoc.md).

/**
 * True when the run was asked to check accessibility, with `E2E_A11Y=1` (`bun run e2e:a11y` sets it): only then do the
 * axe walk (`accessibility.spec.ts`, its own Playwright project) and the axe checks inside other specs run.
 */
export const AXE = process.env.E2E_A11Y === "1";
