// device-cookie.ts: whether the device cookie gets the `__Host-` prefix and `Secure`: only over HTTPS, which is
// decided by APP_BASE_URL, never by request headers (SPEC Section 11.1).

/**
 * Whether the app is served over HTTPS.
 *
 * @param baseUrl - The public URL; defaults to `APP_BASE_URL`.
 * @returns True for an `https:` URL.
 */
export function cookiesAreSecure(baseUrl: string | undefined = process.env.APP_BASE_URL): boolean {
  try {
    return new URL(baseUrl ?? "").protocol === "https:";
  } catch {
    return false;
  }
}
