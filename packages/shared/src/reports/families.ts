// families.ts: a browser's and an operating system's family, read from the User-Agent, as reports carry them: one of a
// few names, never a version, a device model, or anything else the string holds.

// TEL-2 (#1874, SPEC Section 6.21). Order matters: Edge and Samsung Internet say Chrome too, and every Chromium says
// Safari, so the narrower names are tried first.
import type { BROWSER_FAMILIES, OS_FAMILIES } from "./schemas";

/** A browser's family. */
export type BrowserFamily = (typeof BROWSER_FAMILIES)[number];

/** An operating system's family. */
export type OsFamily = (typeof OS_FAMILIES)[number];

/**
 * The browser's family.
 *
 * @param userAgent - `navigator.userAgent`.
 * @returns Its family, `other` for one not on the list.
 */
export function browserFamily(userAgent: string): BrowserFamily {
  if (/\bEdg(?:e|A|iOS)?\//u.test(userAgent)) return "edge";
  if (/\bSamsungBrowser\//u.test(userAgent)) return "samsung";
  if (/\b(?:Firefox|FxiOS)\//u.test(userAgent)) return "firefox";
  if (/\b(?:Chrome|CriOS|Chromium)\//u.test(userAgent)) return "chrome";
  if (/\bSafari\//u.test(userAgent) || /\bAppleWebKit\//u.test(userAgent)) return "safari";
  return "other";
}

/**
 * The operating system's family.
 *
 * @param userAgent - `navigator.userAgent`.
 * @returns Its family, `other` for one not on the list.
 */
export function osFamily(userAgent: string): OsFamily {
  if (/\b(?:iPhone|iPad|iPod)\b/u.test(userAgent)) return "ios";
  if (/\bAndroid\b/u.test(userAgent)) return "android";
  if (/\bCrOS\b/u.test(userAgent)) return "chromeos";
  if (/\bWindows\b/u.test(userAgent)) return "windows";
  if (/\bMac OS X\b|\bMacintosh\b/u.test(userAgent)) return "macos";
  if (/\bLinux\b|\bX11\b/u.test(userAgent)) return "linux";
  return "other";
}
