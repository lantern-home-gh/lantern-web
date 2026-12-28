// boot-loader.tsx: the Lantern mark from a page's first paint, its flame flickering, until the app has drawn a screen,
// so a launch, cold or after the phone dropped the page, never shows an empty one (#1709).

import { LanternMark } from "./lantern-mark";

/**
 * Rendered in the HTML itself by both root layouts, before any script runs. The stylesheet hides it as soon as the
 * page holds a `<main>` that isn't a loading one (`data-booting`), so it needs no JavaScript and hands over to
 * nothing: `AppLoading` and the display's wait carry `data-booting`, and the flicker carries on until a screen draws.
 * Decorative: the screens say what's happening to a screen reader.
 */
export function BootLoader() {
  return (
    <div aria-hidden="true" data-boot-loader className="boot-loader app-loading">
      <LanternMark size={72} />
    </div>
  );
}
