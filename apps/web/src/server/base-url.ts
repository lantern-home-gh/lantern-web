// base-url.ts: the public URL links are built on (`APP_BASE_URL`), falling back to the request's own origin where
// it isn't set (local development and tests).

/**
 * The base URL for links the server hands out.
 *
 * @param request - The request, whose origin is the fallback.
 * @param configured - `APP_BASE_URL`; defaults to the environment's.
 * @returns The base URL.
 */
export function publicBaseUrl(
  request: Request,
  configured: string | undefined = process.env.APP_BASE_URL,
): string {
  return configured !== undefined && URL.canParse(configured)
    ? configured
    : new URL(request.url).origin;
}
