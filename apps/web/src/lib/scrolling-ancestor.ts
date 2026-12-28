// scrolling-ancestor.ts: the nearest box an element scrolls in, for a look-ahead that must measure from it rather than
// the viewport, such as a list asking for its next page.

/** What {@link scrollingAncestor} walks: each element's parent, up to the document's root. */
export interface ScrollNode {
  readonly parentElement: ScrollNode | null;
}

/**
 * The nearest ancestor of an element that scrolls vertically, the box a look-ahead must measure from.
 *
 * @param node - The element.
 * @param overflowOf - An element's computed `overflow-y`; the browser's by default.
 * @returns The ancestor, or null when only the viewport scrolls.
 */
export function scrollingAncestor<Node extends ScrollNode>(
  node: Node,
  overflowOf: (element: Node) => string = (element) =>
    getComputedStyle(element as unknown as Element).overflowY,
): Node | null {
  for (let parent = node.parentElement as Node | null; parent !== null;) {
    if (["auto", "scroll", "overlay"].includes(overflowOf(parent))) return parent;
    parent = parent.parentElement as Node | null;
  }
  return null;
}
