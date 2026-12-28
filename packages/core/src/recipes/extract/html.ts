// html.ts: reading HTML for recipe import with parse5, the WHATWG parser browsers follow, loaded on first use.

// Walking a document's elements, reading attributes and text, and turning a fragment of HTML into plain text
// (docs/decisions/237-html-parser.md).

import type * as Parse5Module from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

/** The parse5 module. */
export type Parse5 = typeof Parse5Module;
export type HtmlDocument = DefaultTreeAdapterTypes.Document;
export type HtmlElement = DefaultTreeAdapterTypes.Element;
type HtmlNode = DefaultTreeAdapterTypes.Node;

let loaded: Promise<Parse5> | null = null;

/**
 * parse5, loaded on first use: a household that never imports a recipe never has it in memory, as with date-holidays
 * (docs/perf.md).
 *
 * @returns The module.
 */
export function loadParse5(): Promise<Parse5> {
  loaded ??= import("parse5");
  return loaded;
}

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/**
 * A node's children. A `<template>`'s content is skipped, as a browser doesn't show it.
 *
 * @param node - Any node.
 * @returns Its children; none for text, comments, and doctypes.
 */
function childrenOf(node: HtmlNode): readonly HtmlNode[] {
  return "childNodes" in node && node.nodeName !== "template" ? node.childNodes : [];
}

/**
 * Every element below a node, in document order. Iterative, so a page nested thousands of elements deep can't
 * overflow the stack.
 *
 * @param node - Where to start; not itself included.
 * @yields Each element.
 */
export function* elementsOf(node: HtmlNode): Generator<HtmlElement> {
  const stack: HtmlNode[] = [];
  const pushChildren = (parent: HtmlNode) => {
    const children = childrenOf(parent);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) stack.push(child);
    }
  };
  pushChildren(node);
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if ("tagName" in next) yield next;
    pushChildren(next);
  }
}

/**
 * Whether an element is HTML, not SVG or MathML (an SVG's `<title>` isn't the page's).
 *
 * @param element - The element.
 * @returns True for HTML.
 */
export function isHtml(element: HtmlElement): boolean {
  return (element.namespaceURI as string) === HTML_NAMESPACE;
}

/**
 * An attribute's value.
 *
 * @param element - The element.
 * @param name - The attribute, lowercase (parse5 lowercases HTML attribute names).
 * @returns Its value, or null when absent.
 */
export function attrOf(element: HtmlElement, name: string): string | null {
  return element.attrs.find((attribute) => attribute.name === name)?.value ?? null;
}

/**
 * The text below a node, as written: a `<script>`'s source, or a `<title>`'s words.
 *
 * @param node - The node.
 * @returns Every text node's value below it, joined.
 */
export function textOf(node: HtmlNode): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  const parts: string[] = [];
  for (const child of childrenOf(node)) parts.push(textOf(child));
  return parts.join("");
}

/** Elements that end a line of text. */
const BLOCKS = new Set([
  "address",
  "article",
  "blockquote",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "li",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul",
]);

/** Elements whose text is never shown. */
const HIDDEN = new Set(["script", "style", "template", "noscript"]);

/**
 * A fragment of HTML as plain text: entities decoded as a browser would (every named and numeric one), tags gone,
 * and a line break for each `<br>` and block. Text with no `<` or `&` is returned as it is, without parsing.
 *
 * @param parse5 - The loaded parser.
 * @param html - The fragment.
 * @returns The text, its lines not yet trimmed.
 */
export function htmlToText(parse5: Parse5, html: string): string {
  if (!html.includes("<") && !html.includes("&")) return html;
  const parts: string[] = [];
  // Exits are markers pushed after a block's children, so the line break lands after its text.
  const stack: (HtmlNode | "exit")[] = [parse5.parseFragment(html)];
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (next === "exit") {
      parts.push("\n");
      continue;
    }
    if (next.nodeName === "#text" && "value" in next) {
      parts.push(next.value);
      continue;
    }
    if (HIDDEN.has(next.nodeName)) continue;
    if (next.nodeName === "br") {
      parts.push("\n");
      continue;
    }
    if (BLOCKS.has(next.nodeName)) {
      parts.push("\n");
      stack.push("exit");
    }
    const children = childrenOf(next);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) stack.push(child);
    }
  }
  return parts.join("");
}
