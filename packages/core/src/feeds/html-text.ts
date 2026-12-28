// html-text.ts: turns the HTML some providers put in an event's notes (Google Calendar's rich-text editor writes
// `<br>`, `<b>`, and links into DESCRIPTION) into the plain text Lantern shows, keeping line breaks and link targets.

/**
 * The most of a description converted. Lantern keeps 4,000 characters of notes, and the notes come from feeds, linked
 * households, and emailed invites, none of them trusted: cut first, a crafted description of megabytes can't hold the
 * worker or the web process up (#1369).
 */
const MAX_HTML = 20_000;

/** The longest link label read as one; a longer one is only stripped of its tags. */
const MAX_LABEL = 2_000;

/** A tag, as far as telling notes with HTML from plain notes goes. */
const TAG = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/i;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Plain text for an event's notes: unchanged when they hold no HTML tags; otherwise line breaks and block ends become
 * newlines, a link becomes its text with its address after it, other tags go, and entities are decoded. The result is
 * shown as text, never rendered as HTML, so this is about readability, not safety.
 *
 * @param notes - The notes as the feed gave them; only the first 20,000 characters are read.
 * @returns The notes as plain text.
 */
export function notesToText(notes: string): string {
  const html = notes.slice(0, MAX_HTML);
  if (!TAG.test(html)) return html;
  const text = html
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(
      // NOTE: the label is bounded: unbounded, an unclosed <a> scanned to the end of the text, once per anchor.
      new RegExp(
        `<a\\s[^>]*href\\s*=\\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\\s\\S]{0,${String(MAX_LABEL)}}?)<\\/a>`,
        "gi",
      ),
      (_match, double: string | undefined, single: string | undefined, label: string) => {
        const href = decodeEntities(double ?? single ?? "");
        const shown = stripTags(label).trim();
        if (shown === "" || shown === href) return href;
        return href === "" ? shown : `${shown} (${href})`;
      },
    );
  return decodeEntities(stripTags(text))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripTags(html: string): string {
  return html.replace(/<[^<>]*>/g, "");
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, name: string) => {
    if (name.startsWith("#")) {
      const code =
        name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : entity;
    }
    return ENTITIES[name.toLowerCase()] ?? entity;
  });
}
