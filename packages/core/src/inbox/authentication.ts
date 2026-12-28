// authentication.ts: whether a message's sender is who its From says, as the mailbox's own provider judged it in the
// Authentication-Results header it added (RFC 8601).

// The allowlist matches the From address, which anyone can write, so on its own it would let a stranger who knows a
// member's address put events on the calendar. Lantern doesn't check DKIM, SPF, or DMARC itself (that takes DNS and
// the message as it arrived over SMTP); the provider that received the message already did, and says so in the
// Authentication-Results header it prepends. Only the topmost one is the provider's: any below it came with the
// message, and a forger can write those too. A provider that adds none (a server on the LAN, say) leaves Lantern
// nothing to check, and the message goes on to the allowlist alone, as docs/guide/setup/inbox.md says.

/** What the provider's Authentication-Results say of a message's From. */
export type SenderVerdict =
  /** DMARC passed, or a DKIM signature or SPF check passed for the From address's domain. */
  | "verified"
  /** The provider checked, and DMARC failed or nothing passed for the From address's domain. */
  | "unverified"
  /** No Authentication-Results at all: the provider checks nothing, so neither can Lantern. */
  | "unchecked";

/**
 * The most of a header read. A provider's runs to a kilobyte or two; without one, the topmost header is the sender's
 * to write, and removing nested comments takes time with the square of its length.
 */
const MAX_HEADER_CHARS = 8 * 1024;

/** One result in an Authentication-Results header: its method, its result, and its properties, all lowercase. */
interface AuthResult {
  readonly method: string;
  readonly result: string;
  readonly props: ReadonlyMap<string, string>;
}

/**
 * Reads an Authentication-Results header's results (RFC 8601, Section 2.2), leaving out the authserv-id before the
 * first semicolon, and comments.
 *
 * @param value - The header's value, unfolded or not, without its name.
 * @returns Each result, lowercase.
 */
export function parseAuthenticationResults(value: string): AuthResult[] {
  let text = value.slice(0, MAX_HEADER_CHARS).replace(/\r?\n[ \t]+/g, " ");
  // Comments nest (RFC 5322's CFWS), so the innermost go first until none is left; a provider's comments often hold
  // semicolons ("domain of x designates y as permitted sender; ...").
  for (let before = ""; before !== text;) {
    before = text;
    text = text.replace(/\([^()]*\)/g, " ");
  }
  const [, ...results] = text.split(";");
  return results.flatMap((part) => {
    const head = /^\s*([a-z0-9-]+)(?:\/\d+)?\s*=\s*([a-z]+)/i.exec(part);
    if (head === null) return [];
    const props = new Map<string, string>();
    for (const [, name, quoted, plain] of part.matchAll(
      /\b([a-z0-9-]+\.[a-z0-9-]+)\s*=\s*(?:"([^"]*)"|([^\s;]+))/gi,
    )) {
      props.set((name ?? "").toLowerCase(), (quoted ?? plain ?? "").toLowerCase());
    }
    return [
      { method: (head[1] ?? "").toLowerCase(), result: (head[2] ?? "").toLowerCase(), props },
    ];
  });
}

/**
 * The domain of an address, or of a bare domain, lowercase.
 *
 * @param value - `user@example.com`, `@example.com`, or `example.com`.
 * @returns The domain.
 */
function domainOf(value: string): string {
  return value.slice(value.lastIndexOf("@") + 1).toLowerCase();
}

/**
 * Whether two domains are aligned as DMARC's relaxed mode has it: the same, or one under the other.
 *
 * NOTE: DMARC compares organizational domains, which takes the Public Suffix List; one domain under the other is the
 * same test without it, for every signer that can exist (no one can sign as a bare public suffix such as `co.uk`).
 *
 * @param a - One domain.
 * @param b - The other.
 * @returns Whether they align.
 */
function aligned(a: string, b: string): boolean {
  if (a === "" || b === "") return false;
  if (a === b) return true;
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  return shorter.includes(".") && longer.endsWith(`.${shorter}`);
}

/**
 * Judges a message's From by the topmost Authentication-Results header, the one the mailbox's provider added: DMARC's
 * result when it gave one for this From (pass or fail), and otherwise a DKIM signature or an SPF check that passed
 * for the From address's domain, which is what DMARC itself counts.
 *
 * @param headers - The message's Authentication-Results values, top first.
 * @param from - The From address.
 * @returns The verdict.
 */
export function senderVerdict(headers: readonly string[], from: string): SenderVerdict {
  const [top] = headers;
  if (top === undefined) return "unchecked";
  const fromDomain = domainOf(from);
  const results = parseAuthenticationResults(top);
  // A DMARC result for another From (a message with two, say) says nothing about this one.
  const dmarc = results.find(
    ({ method, props }) =>
      method === "dmarc" && (props.get("header.from") ?? fromDomain) === fromDomain,
  );
  if (dmarc?.result === "pass") return "verified";
  if (dmarc?.result === "fail") return "unverified";
  const passed = results.some(({ method, result, props }) => {
    if (result !== "pass") return false;
    if (method === "dkim") {
      const signer = props.get("header.d") ?? props.get("header.i");
      return signer !== undefined && aligned(domainOf(signer), fromDomain);
    }
    if (method === "spf") {
      const sender = props.get("smtp.mailfrom");
      return sender !== undefined && aligned(domainOf(sender), fromDomain);
    }
    return false;
  });
  return passed ? "verified" : "unverified";
}
