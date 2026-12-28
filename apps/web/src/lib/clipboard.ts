// clipboard.ts: copies text for a Copy button, where the browser lets a page write to the clipboard.

/** The part of `navigator` copying needs; its clipboard is missing outside a secure context. */
export interface ClipboardHost {
  readonly clipboard?: Pick<Clipboard, "writeText">;
}

/**
 * Copies text to the clipboard. The Clipboard API exists only in a secure context (HTTPS or localhost), so over plain
 * HTTP on the LAN `navigator.clipboard` is undefined and calling it threw; the browser may also refuse the write. Either
 * way this resolves false rather than throwing, and the screen keeps the text selectable for copying by hand.
 *
 * Side effect: writes the clipboard.
 *
 * @param text - What to copy.
 * @param host - Where the clipboard is: the browser's `navigator`, or a stand-in in tests.
 * @returns Whether the text was copied.
 */
export async function copyText(text: string, host: ClipboardHost = navigator): Promise<boolean> {
  if (host.clipboard === undefined) return false;
  try {
    await host.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
