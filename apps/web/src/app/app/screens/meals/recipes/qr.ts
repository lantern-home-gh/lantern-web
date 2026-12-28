// qr.ts: what the display's recipe QR codes carry: a recipe's source page, and the app's page for adding a recipe, so a
// phone opens what the display can't (it never navigates away).

/**
 * The app's page for adding a recipe on this server: the link field, or the editor while import is off.
 *
 * @param origin - The server's origin as the display loaded it, such as `https://lantern.example.com`.
 * @returns The page's address.
 */
export function addRecipeTarget(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/app/meals/recipes/new`;
}

/**
 * A recipe's source page, for its QR code: the stored link (the server already took out tracking), when it is a web
 * link. Anything else gets no code.
 *
 * @param sourceUrl - The recipe's link, if it has one.
 * @returns The address to encode, or null for none.
 */
export function sourceTarget(sourceUrl: string | null): string | null {
  if (sourceUrl === null) return null;
  try {
    const url = new URL(sourceUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
