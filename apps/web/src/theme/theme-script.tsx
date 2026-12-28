// theme-script.tsx: the inline <script> that sets the theme before the first paint (theme.ts).

import { THEME_SCRIPT } from "./theme";

/** Inline script for the document head; it has no dependencies and runs synchronously. */
export function ThemeScript() {
  // The script is a constant written in this repository, not user input, so inlining it is safe.
  // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml -- as above
  return <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
