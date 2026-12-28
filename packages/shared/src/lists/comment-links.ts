// comment-links.ts: the links in a comment: where they are in its text, which get a preview, and what a link's own
// address says about its page.

// Pure, and shared: the server keeps a preview for each link it finds, and the browser finds the same ones in the text
// it draws, a comment still waiting to be sent included.

/** How many of a comment's links get a preview; the rest are links in its text. */
export const MAX_COMMENT_LINKS = 3;

/** The longest address that counts as a link. */
export const MAX_LINK_LENGTH = 2048;

/** A run of a comment's text: words, or a link and the address it opens. */
export type CommentPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly url: string };

/** A web address in running text, up to the next space, quote, or angle bracket. */
const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"“”]+/giu;

/** The brackets an address may hold in pairs, by the one that closes. */
const OPENERS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };

/**
 * An address without the punctuation of the sentence around it: "(see example.com/a)." leaves the bracket and the full
 * stop out, while a bracket the address opened itself stays, as Wikipedia's do.
 *
 * @param found - The run of characters found.
 * @returns The address.
 */
function trimAddress(found: string): string {
  let address = found;
  for (;;) {
    const last = address.at(-1) ?? "";
    const opener = OPENERS[last];
    const unpaired =
      opener !== undefined && address.split(last).length > address.split(opener).length;
    if (!unpaired && !/[.,;:!?'’*_…]/u.test(last)) return address;
    address = address.slice(0, -1);
  }
}

/**
 * What an address in the text opens.
 *
 * @param address - As written; one that starts with `www.` is read as https.
 * @returns The absolute http(s) address, or null for one too long, that isn't a URL, or that carries a login.
 */
function openable(address: string): string | null {
  try {
    const url = new URL(/^www\./iu.test(address) ? `https://${address}` : address);
    // SECURITY: "https://bank.example@evil.example/" reads as the first host and opens the second.
    if (url.username !== "" || url.password !== "") return null;
    return url.href.length > MAX_LINK_LENGTH ? null : url.href;
  } catch {
    return null;
  }
}

/**
 * Splits a comment into its words and its links, in order.
 *
 * @param text - The comment.
 * @returns The parts, whose text put together is the comment's.
 */
export function commentParts(text: string): CommentPart[] {
  const parts: CommentPart[] = [];
  let from = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const address = trimAddress(match[0]);
    const url = openable(address);
    if (url === null) continue;
    if (match.index > from) parts.push({ kind: "text", text: text.slice(from, match.index) });
    parts.push({ kind: "link", text: address, url });
    from = match.index + address.length;
  }
  if (from < text.length) parts.push({ kind: "text", text: text.slice(from) });
  return parts;
}

/**
 * The links in a comment that get a preview.
 *
 * @param text - The comment.
 * @returns The first {@link MAX_COMMENT_LINKS} addresses, each once.
 */
export function commentLinks(text: string): string[] {
  const urls = commentParts(text).flatMap((part) => (part.kind === "link" ? [part.url] : []));
  return [...new Set(urls)].slice(0, MAX_COMMENT_LINKS);
}

/**
 * Whether a piece of an address is a code rather than a word: a long number ("312345"), or letters with several digits
 * among them ("w004512345", "B07FZ8S74R"). A short number is part of a name ("60 inch lamp").
 *
 * @param word - The piece.
 * @returns True for a code.
 */
function isCode(word: string): boolean {
  if (/^\d{1,4}$/u.test(word)) return false;
  return word.replace(/\D/gu, "").length > 2;
}

/**
 * What a link's address says its page is, for a page nobody fetched or that refused: a shop's address usually spells
 * out the product ("/p/Hampton-Bay-71-in-Bronze-Floor-Lamp/312345" is "Hampton Bay 71 in Bronze Floor Lamp").
 *
 * @param url - The link.
 * @returns The part of its path with the most words, with codes and file endings left out and a capital first letter;
 *   null when no part has two.
 */
export function addressTitle(url: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  let best: string[] = [];
  for (const segment of path.split("/")) {
    const words = segment
      .replace(/\.[a-z]{3,5}$/iu, "")
      .split(/[-_+\s]+/u)
      .filter((word) => word !== "" && !isCode(word));
    if (words.filter((word) => /\p{L}{2,}/u.test(word)).length > best.length) best = words;
  }
  if (best.filter((word) => /\p{L}{2,}/u.test(word)).length < 2) return null;
  const title = best.join(" ");
  return title.charAt(0).toLocaleUpperCase() + title.slice(1);
}
