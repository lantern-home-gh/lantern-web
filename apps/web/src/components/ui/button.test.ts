// button.test.ts: a Button that waits for the server: its spinner, its state for assistive technology, and when it can
// be pressed. Rendered on the server's renderer, so no DOM is needed.

import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IconButton } from "../icon-button";
import { Button } from "./button";

/**
 * A Button's markup.
 *
 * @param props - Its props.
 * @returns The HTML.
 */
const markup = (props: ComponentProps<typeof Button>) =>
  renderToStaticMarkup(createElement(Button, { children: "Add", ...props }));

const SPINNER = 'data-slot="spinner"';

describe("Button", () => {
  it("spins, says it's busy, and can't be pressed while pending", () => {
    const html = markup({ pending: true });
    expect(html).toContain(SPINNER);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Add");
  });

  // The `disabled` attribute would drop the focus on the page as someone presses Save (WCAG 2.4.3).
  it("keeps the focus while it waits, and while it's unavailable otherwise", () => {
    expect(markup({ pending: true })).not.toMatch(/ disabled(=|\s|>)/);
    expect(markup({ pending: false, disabled: true })).not.toMatch(/ disabled(=|\s|>)/);
    expect(markup({ disabled: true })).toMatch(/ disabled(=|\s|>)/);
  });

  // Quick add's transactions queue, so the next can be added while one is on its way (BUD-9).
  it("can be pressed while it spins when asked", () => {
    const html = markup({ pending: true, pressableWhilePending: true });
    expect(html).toContain(SPINNER);
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("shows no spinner otherwise", () => {
    expect(markup({ pending: false })).not.toContain(SPINNER);
    expect(markup({})).not.toContain(SPINNER);
  });

  // Children passed on here, even undefined ones, would empty a link given as `render`.
  it("leaves a render element's own children alone", () => {
    const link = createElement("a", { href: "/app" }, "Open");
    const html = renderToStaticMarkup(createElement(Button, { nativeButton: false, render: link }));
    expect(html).toContain("Open");
  });
});

describe("IconButton", () => {
  it("spins in place of its icon and keeps the focus", () => {
    const html = renderToStaticMarkup(
      createElement(IconButton, { label: "Move up", pending: true }),
    );
    expect(html).toContain(SPINNER);
    expect(html).toContain('aria-label="Move up"');
    expect(html).not.toMatch(/ disabled(=|\s|>)/);
  });
});
