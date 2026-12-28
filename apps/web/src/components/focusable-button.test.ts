// focusable-button.test.ts: buttons that turn unavailable while focused stay focusable, rendered on the server's
// renderer so no DOM is needed.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HabitCard } from "./chores/habit-card";
import { FocusableButton } from "./focusable-button";
import { IconButton } from "./icon-button";

/**
 * The opening tag of each button in some markup.
 *
 * @param markup - Rendered HTML.
 * @returns The `<button …>` tags, in order.
 */
function buttonTags(markup: string): string[] {
  return markup.match(/<button[^>]*>/g) ?? [];
}

/**
 * The one button in some markup.
 *
 * @param markup - Rendered HTML holding a single button.
 * @returns Its opening tag.
 */
function onlyButton(markup: string): string {
  const [tag, ...rest] = buttonTags(markup);
  expect(rest).toEqual([]);
  return tag ?? "";
}

/** Whether a tag carries the `disabled` attribute itself, which drops the focus from a focused button. */
const DISABLED_ATTRIBUTE = / disabled(=""|\s|>)/;

describe("FocusableButton", () => {
  // A button given `disabled` while it has the focus drops it on the page, and in the photo viewer the arrow keys then
  // stopped working (#1395): an unavailable FocusableButton must be aria-disabled, never disabled, and stay tabbable.
  it("is aria-disabled and tabbable rather than disabled", () => {
    const tag = onlyButton(
      renderToStaticMarkup(createElement(FocusableButton, { disabled: true, children: "Save" })),
    );
    expect(tag).toContain('aria-disabled="true"');
    expect(tag).toContain('tabindex="0"');
    expect(tag).not.toMatch(DISABLED_ATTRIBUTE);
  });

  it("looks as a disabled button does while unavailable", () => {
    const tag = onlyButton(
      renderToStaticMarkup(createElement(FocusableButton, { disabled: true })),
    );
    expect(tag).toContain("aria-disabled:opacity-50");
    expect(tag).toContain("aria-disabled:pointer-events-none");
  });

  it("is an ordinary button while it can be pressed", () => {
    const tag = onlyButton(
      renderToStaticMarkup(createElement(FocusableButton, { children: "Save" })),
    );
    expect(tag).not.toContain('aria-disabled="true"');
    expect(tag).not.toMatch(DISABLED_ATTRIBUTE);
  });
});

describe("IconButton", () => {
  it("is disabled as usual unless asked to stay focusable", () => {
    const tag = onlyButton(
      renderToStaticMarkup(createElement(IconButton, { label: "Next photo", disabled: true })),
    );
    expect(tag).toMatch(DISABLED_ATTRIBUTE);
  });

  it("stays focusable while disabled when asked", () => {
    const tag = onlyButton(
      renderToStaticMarkup(
        createElement(IconButton, {
          label: "Next photo",
          focusableWhenDisabled: true,
          disabled: true,
        }),
      ),
    );
    expect(tag).toContain('aria-disabled="true"');
    expect(tag).toContain('aria-label="Next photo"');
    expect(tag).not.toMatch(DISABLED_ATTRIBUTE);
  });
});

describe("HabitCard", () => {
  const card = (canTakeOne: boolean, disabled = false) =>
    buttonTags(
      renderToStaticMarkup(
        createElement(HabitCard, {
          title: "Read",
          emoji: null,
          progress: "0 of 5 this week",
          streak: null,
          met: false,
          color: "lime",
          canTakeOne,
          disabled,
          addLabel: "Log Read",
          takeLabel: "Take one off Read",
          onAdd: () => undefined,
          onTake: () => undefined,
        }),
      ),
    );

  // − used to leave at zero, so taking the last one off dropped the focus with it (#1395).
  it("keeps − at zero, unavailable but focusable", () => {
    const take = card(false).find((tag) => tag.includes('aria-label="Take one off Read"'));
    expect(take).toBeDefined();
    expect(take).toContain('aria-disabled="true"');
    expect(take).not.toMatch(DISABLED_ATTRIBUTE);
  });

  it("disables both buttons as usual in a column the viewer can't check off", () => {
    const tags = card(true, true);
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(tag).toMatch(DISABLED_ATTRIBUTE);
  });
});
