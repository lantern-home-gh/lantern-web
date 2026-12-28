// theme.ts: the theme on screen: light, dark, one of the colour themes built on them, or "seasonal", the colour theme
// of the season at the household (its hemisphere on <html> as data-hemisphere).

// A device's own choice is in localStorage; without one, the household's default (on <html> as data-theme-default, put
// there by the root layout and kept current by the app) decides, and without that, the OS picks light or dark. A choice
// sets `data-theme` to its base (light or dark, which the member colours, accents, and `dark:` utilities follow) and,
// for a colour theme, `data-palette` to its name. The inline script below applies the same rule before the first paint.

import {
  THEME_CHOICES,
  Temporal,
  schemeOf,
  seasonOf,
  type Accent,
  type HouseholdTheme,
  type Season,
  type ThemeChoice,
} from "@app/shared";

/** A device's choice: a theme, `auto` (the household's, else the OS's), or `seasonal` (THM-4). */
export type ThemeMode = ThemeChoice | "auto" | "seasonal";

/** The localStorage key of the device's own choice; absent while it follows the household or the OS. */
export const THEME_STORAGE_KEY = "lantern.theme";

/**
 * The event {@link setThemeMode} dispatches on `window` once it has stored a choice: the storage event reaches only the
 * other tabs, so this tells the pickers in this one.
 */
export const THEME_MODE_EVENT = "lantern:theme-mode";

/** The attribute on `<html>` the stylesheet reads: `light` or `dark`, the base of whatever theme is chosen. */
export const THEME_ATTRIBUTE = "data-theme";

/** The attribute on `<html>` that names a colour theme (THM-4); absent for plain light and dark. */
export const PALETTE_ATTRIBUTE = "data-palette";

/** The attribute on `<html>` that carries the household's default theme; absent while that is `auto`. */
export const THEME_DEFAULT_ATTRIBUTE = "data-theme-default";

/** The attribute on `<html>` that carries the household's accent; absent while that is teal, the themes' own. */
export const ACCENT_ATTRIBUTE = "data-accent";

/** The attribute on `<html>` that says the household is south of the equator, for the seasons; absent in the north. */
export const HEMISPHERE_ATTRIBUTE = "data-hemisphere";

/**
 * Whether a stored or attribute value is a theme Lantern has.
 *
 * @param value - The value read.
 * @returns True for one of `THEME_CHOICES`.
 */
export function isThemeChoice(value: unknown): value is ThemeChoice {
  return THEME_CHOICES.some((choice) => choice === value);
}

/**
 * Whether a stored or attribute value is a choice that isn't `auto`: a theme, or `seasonal`.
 *
 * @param value - The value read.
 * @returns True for a theme or `seasonal`.
 */
function isChoice(value: unknown): value is ThemeChoice | "seasonal" {
  return value === "seasonal" || isThemeChoice(value);
}

/**
 * Sets the household's accent on `<html>`, which the design tokens' accent rules read. Side effect: writes the
 * attribute.
 *
 * @param accent - The household's accent.
 */
export function setAccent(accent: Accent): void {
  if (accent === "teal") document.documentElement.removeAttribute(ACCENT_ATTRIBUTE);
  else document.documentElement.setAttribute(ACCENT_ATTRIBUTE, accent);
}

/**
 * The season now at the household, by this device's calendar and the hemisphere on `<html>`.
 *
 * @returns The season.
 */
export function currentSeason(): Season {
  const southern = document.documentElement.getAttribute(HEMISPHERE_ATTRIBUTE) === "south";
  return seasonOf(Temporal.Now.plainDateISO().month, southern);
}

/**
 * The season's theme for a preview, safe to call while rendering on the server, where it assumes spring.
 *
 * @returns The season now, or `spring` without a document.
 */
export function seasonPreview(): Season {
  return typeof document === "undefined" ? "spring" : currentSeason();
}

/**
 * Says on `<html>` which hemisphere the household is in, and re-applies the theme. Side effect: writes the attributes.
 *
 * @param southern - Whether the household's latitude is south of the equator; false without a location.
 */
export function setHemisphere(southern: boolean): void {
  if (southern) document.documentElement.setAttribute(HEMISPHERE_ATTRIBUTE, "south");
  else document.documentElement.removeAttribute(HEMISPHERE_ATTRIBUTE);
  applyTheme(readThemeMode());
}

/**
 * The theme a mode resolves to.
 *
 * @param mode - The device's choice, or `auto`.
 * @param prefersDark - Whether the OS asks for dark.
 * @param fallback - The household's default, used while the mode is `auto`.
 * @param season - The season now, for `seasonal`.
 * @returns The theme to apply.
 */
export function resolveTheme(
  mode: ThemeMode,
  prefersDark: boolean,
  fallback: HouseholdTheme = "auto",
  season: Season = "spring",
): ThemeChoice {
  const chosen = mode === "auto" ? fallback : mode;
  if (chosen === "seasonal") return season;
  if (chosen !== "auto") return chosen;
  return prefersDark ? "dark" : "light";
}

/**
 * The device's own choice.
 *
 * @returns The stored mode, or `auto` when nothing (or something unreadable) is stored.
 */
export function readThemeMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isChoice(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

/**
 * The household's default, as the root layout or the app put it on `<html>`.
 *
 * @returns The default, or `auto` when none is set.
 */
export function readThemeDefault(): HouseholdTheme {
  const value = document.documentElement.getAttribute(THEME_DEFAULT_ATTRIBUTE);
  return isChoice(value) ? value : "auto";
}

/**
 * Stores the device's choice and applies it. Side effects: writes localStorage (or clears the key for `auto`), and
 * dispatches {@link THEME_MODE_EVENT} on `window`.
 *
 * @param mode - The choice.
 */
export function setThemeMode(mode: ThemeMode): void {
  try {
    if (mode === "auto") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Private mode or a full store: the choice lasts for this page only.
  }
  applyTheme(mode);
  window.dispatchEvent(new Event(THEME_MODE_EVENT));
}

/**
 * Follows the device's choice, for `useSyncExternalStore` with {@link readThemeMode}: this tab's choices through
 * {@link THEME_MODE_EVENT}, and other tabs' through the storage event, so no picker keeps a choice of its own that hides
 * a later one made elsewhere. Side effect: adds listeners to `window` until unsubscribed.
 *
 * @param onChange - Called when the stored choice may have changed.
 * @returns The unsubscriber.
 */
export function subscribeThemeMode(onChange: () => void): () => void {
  const storage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(THEME_MODE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(THEME_MODE_EVENT, onChange);
  };
}

/**
 * Sets `data-theme` and `data-palette` for a mode, from the household's default, the season, and the OS. Side effect:
 * writes the attributes.
 *
 * @param mode - The device's choice.
 */
export function applyTheme(mode: ThemeMode): void {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const choice = resolveTheme(mode, prefersDark, readThemeDefault(), currentSeason());
  const root = document.documentElement;
  root.setAttribute(THEME_ATTRIBUTE, schemeOf(choice));
  if (choice === "light" || choice === "dark") root.removeAttribute(PALETTE_ATTRIBUTE);
  else root.setAttribute(PALETTE_ATTRIBUTE, choice);
}

/**
 * Sets the household's default on `<html>` and re-applies the theme. Side effect: writes the attributes.
 *
 * @param theme - The household's default.
 */
export function setThemeDefault(theme: HouseholdTheme): void {
  if (theme === "auto") document.documentElement.removeAttribute(THEME_DEFAULT_ATTRIBUTE);
  else document.documentElement.setAttribute(THEME_DEFAULT_ATTRIBUTE, theme);
  applyTheme(readThemeMode());
}

/** Each theme's base, for the inline script: `{"light":"light","dark":"dark","linen":"light",…}`. */
const SCHEMES = JSON.stringify(
  Object.fromEntries(THEME_CHOICES.map((choice) => [choice, schemeOf(choice)])),
);

/** The season of each month (January first), north then south, so the script needs no date arithmetic of its own. */
const SEASON_BY_MONTH = JSON.stringify(
  [false, true].map((southern) =>
    Array.from({ length: 12 }, (_, index) => seasonOf(index + 1, southern)),
  ),
);

/**
 * The inline script the root layout runs before the first paint: the stored choice, else the household's default
 * from the attribute, else the OS; `seasonal` becomes this month's season in the household's hemisphere. It keeps
 * following the OS and other tabs' choices. It reads the month from `Date`, the one place outside the database mappers
 * that may: it runs before any module, Temporal's included.
 */
export const THEME_SCRIPT = `(function(){var k=${JSON.stringify(THEME_STORAGE_KEY)},a=${JSON.stringify(THEME_ATTRIBUTE)},p=${JSON.stringify(PALETTE_ATTRIBUTE)},d=${JSON.stringify(THEME_DEFAULT_ATTRIBUTE)},hs=${JSON.stringify(HEMISPHERE_ATTRIBUTE)},s=${SCHEMES},n=${SEASON_BY_MONTH},m=window.matchMedia("(prefers-color-scheme: dark)"),r=document.documentElement;function h(v){return typeof v==="string"&&(v==="seasonal"||Object.prototype.hasOwnProperty.call(s,v))}function f(){var v=null;try{v=localStorage.getItem(k)}catch(e){}if(!h(v)){v=r.getAttribute(d)}if(!h(v)){v=m.matches?"dark":"light"}if(v==="seasonal"){v=n[r.getAttribute(hs)==="south"?1:0][new Date().getMonth()]}r.setAttribute(a,s[v]);if(v===s[v]){r.removeAttribute(p)}else{r.setAttribute(p,v)}}f();m.addEventListener("change",f);window.addEventListener("storage",function(e){if(e.key===k||e.key===null)f()})})();`;
