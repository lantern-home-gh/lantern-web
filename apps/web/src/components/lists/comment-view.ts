// comment-view.ts: how a comment on a list item reads: which of its links show as cards, the words on a card, a link
// shortened in running text, and when it was written.

import {
  addressTitle,
  commentLinks,
  commentParts,
  sourceHostOf,
  Temporal,
  type LinkPreview,
} from "@app/shared";

/** The longest a link shows in running text, in characters. */
const MAX_SHOWN_ADDRESS = 40;

/** A picture narrower than this, in pixels, is a site's mark rather than a picture of the thing. */
const SMALL_PICTURE = 240;

/**
 * The cards a comment shows: its links as the server knows them, or, from an answer kept from before previews, the
 * ones its text has, with nothing known about their pages.
 *
 * @param text - The comment.
 * @param links - Its links from the wire.
 * @returns A link per card, in the text's order.
 */
export function commentCards(
  text: string,
  links: readonly LinkPreview[] | undefined,
): readonly LinkPreview[] {
  return (
    links ??
    commentLinks(text).map((url) => ({
      url,
      status: "failed",
      title: null,
      description: null,
      siteName: null,
      image: null,
    }))
  );
}

/**
 * Whether a comment is only links that each show as a card, so its text would only repeat their addresses.
 *
 * @param text - The comment.
 * @param cards - Its cards.
 * @returns True when the cards say it all.
 */
export function onlyCards(text: string, cards: readonly LinkPreview[]): boolean {
  const shown = new Set(cards.map((card) => card.url));
  return commentParts(text).every((part) =>
    part.kind === "link" ? shown.has(part.url) : part.text.trim() === "",
  );
}

/**
 * A link as running text shows it: its host and path, without the scheme, `www.`, or the query, cut to one short run.
 *
 * @param url - The link.
 * @returns The address, such as "schoolhouse.com/products/isaac-sconce".
 */
export function shortAddress(url: string): string {
  let address: string;
  try {
    const { pathname } = new URL(url);
    address = `${sourceHostOf(url) ?? ""}${pathname === "/" ? "" : pathname}`;
  } catch {
    address = url;
  }
  return address.length <= MAX_SHOWN_ADDRESS
    ? address
    : `${address.slice(0, MAX_SHOWN_ADDRESS - 1)}…`;
}

/** What a link's card says. */
export interface CardWords {
  readonly title: string;
  readonly description: string | null;
  /** Where the link goes; null when the title already is that. */
  readonly site: string | null;
}

/**
 * The words on a link's card. Its title is the page's own, else what its address spells out, else its host.
 *
 * SECURITY: a page names itself, so its host always shows with the name it gives, "Amazon · a.co", unless the host
 * says the same.
 *
 * @param link - The link and what its page said.
 * @returns The words.
 */
export function cardWords(link: LinkPreview): CardWords {
  const host = sourceHostOf(link.url) ?? link.url;
  const title = link.title ?? addressTitle(link.url) ?? host;
  const letters = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const name =
    link.siteName === null || letters(host).includes(letters(link.siteName)) ? null : link.siteName;
  return {
    title,
    description: link.description,
    site: name !== null ? `${name} · ${host}` : title === host ? null : host,
  };
}

/** How a card shows its picture: across the card, whole on a plain ground, or small beside the words. */
export type PictureShape = "wide" | "tall" | "small";

/**
 * How a card shows its picture, by the picture's size: a tall one, such as a floor lamp's, shows whole rather than cut
 * to its middle, and a site's small mark isn't blown up to the card's width.
 *
 * @param picture - Its size in pixels.
 * @param picture.width - Its width.
 * @param picture.height - Its height.
 * @returns The shape.
 */
export function pictureShape(picture: {
  readonly width: number;
  readonly height: number;
}): PictureShape {
  if (picture.width < SMALL_PICTURE) return "small";
  return picture.height > picture.width ? "tall" : "wide";
}

/**
 * When a comment was written, in words: "7:15 PM" today, "12 Dec, 7:15 PM" before that, with the year for an earlier
 * one, on the household's clock.
 *
 * @param createdAt - When.
 * @param context - The household's today and zone, and the locale and clock to word it with.
 * @param context.today - The household's today.
 * @param context.timeZone - The household's zone.
 * @param context.locale - The locale.
 * @param context.hourCycle - The household's clock.
 * @returns The words.
 */
export function commentWhen(
  createdAt: Temporal.Instant,
  context: {
    readonly today: Temporal.PlainDate;
    readonly timeZone: string;
    readonly locale: string;
    readonly hourCycle: "h12" | "h24";
  },
): string {
  const day = createdAt.toZonedDateTimeISO(context.timeZone).toPlainDate();
  const sameDay = Temporal.PlainDate.compare(day, context.today) === 0;
  return new Intl.DateTimeFormat(context.locale, {
    ...(sameDay ? {} : { day: "numeric", month: "short" }),
    ...(day.year === context.today.year ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
    // Intl's h24 counts hours 1 to 24, so midnight would read 24:15: the household's 24-hour clock is Intl's h23.
    hourCycle: context.hourCycle === "h24" ? "h23" : "h12",
    timeZone: context.timeZone,
  }).format(createdAt.epochMilliseconds);
}
