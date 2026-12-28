// theme-picker.test.ts: the theme tiles fill their container in a grid, three across on a phone, stay one radio group,
// and set the editor themes apart with a line saying they aren't contrast-checked; rendered on the server, no DOM.

import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { THEME_GRID_CLASS, ThemePicker, type ThemeOption } from "./theme-picker";

const OPTIONS: readonly ThemeOption<string>[] = [
  { value: "auto", label: "Auto", theme: null },
  { value: "light", label: "Light", theme: "light" },
  { value: "dark", label: "Dark", theme: "dark" },
  { value: "contrast", label: "High contrast", theme: "contrast" },
];

/** The editor themes' group words, as en.json has them. */
const EDITOR_WORDS = { title: "Editor themes", note: "Not checked for contrast." };

/**
 * The picker's markup, with Dark chosen.
 *
 * @param options - Its options; the four above by default.
 * @returns Rendered HTML.
 */
function markup(options: readonly ThemeOption<string>[] = OPTIONS): string {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: { app: { editorThemes: EDITOR_WORDS } },
      children: createElement(ThemePicker<string>, {
        label: "Appearance",
        value: "dark",
        options,
        onValueChange: () => undefined,
      }),
    }),
  );
}

describe("ThemePicker's layout", () => {
  // #1788: inside a settings card, which lines its content up at the start, the grid shrank to one column, so every
  // theme stood in one long column on a phone.
  it("fills its container, so the grid has the card's width to lay columns in", () => {
    const fieldset = /<fieldset class="([^"]*)"/.exec(markup())?.[1] ?? "";
    expect(fieldset.split(" ")).toEqual(expect.arrayContaining(["w-full", "min-w-0"]));
  });

  it("lays the tiles three across below md, and as many as fit from md", () => {
    const classes = THEME_GRID_CLASS.split(" ");
    expect(classes).toContain("grid-cols-3");
    expect(classes).toContain("md:grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]");
    expect(markup()).toContain(`<div class="${THEME_GRID_CLASS}">`);
  });
});

describe("ThemePicker's radio group", () => {
  it("is one named group of radios, each named, the chosen one checked and marked by more than colour", () => {
    const html = markup();
    expect(html).toContain("<legend");
    expect(html).toContain("Appearance");
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(OPTIONS.length);
    const names = new Set(radios.map((radio) => /name="([^"]*)"/.exec(radio)?.[1]));
    expect(names.size).toBe(1);
    for (const option of OPTIONS) {
      expect(radios.some((radio) => radio.includes(`aria-label="${option.label}"`))).toBe(true);
    }
    const checked = radios.filter((radio) => radio.includes(' checked=""'));
    expect(checked).toHaveLength(1);
    expect(checked[0]).toContain('value="dark"');
    // The chosen tile's check mark, beside its ring, so the choice isn't told by colour alone.
    expect(html.match(/lucide-check/g) ?? []).toHaveLength(1);
  });

  it("keeps the focus ring on each tile for the keyboard", () => {
    const labels = markup().match(/<label[^>]*>/g) ?? [];
    expect(labels).toHaveLength(OPTIONS.length);
    for (const label of labels) expect(label).toContain("has-focus-visible:ring-2");
  });
});

describe("ThemePicker's editor themes (#1914)", () => {
  const withEditor: readonly ThemeOption<string>[] = [
    ...OPTIONS,
    { value: "solarized", label: "Solarized Dark", theme: "solarized" },
    { value: "nord", label: "Nord", theme: "nord" },
  ];

  it("THM-4: sets them apart after the rest, under a heading and a line saying they aren't contrast-checked", () => {
    const html = markup(withEditor);
    const heading = html.indexOf(EDITOR_WORDS.title);
    expect(heading).toBeGreaterThan(html.indexOf('aria-label="High contrast"'));
    expect(html.indexOf('aria-label="Solarized Dark"')).toBeGreaterThan(heading);
    expect(html).toContain(EDITOR_WORDS.note);
  });

  it("THM-4: keeps them in the one radio group, each described by that line", () => {
    const html = markup(withEditor);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(new Set(radios.map((radio) => /name="([^"]*)"/.exec(radio)?.[1])).size).toBe(1);
    const noteId = /<p id="([^"]*)"[^>]*>Not checked for contrast\./.exec(html)?.[1];
    expect(noteId).toBeDefined();
    const described = radios.filter((radio) =>
      radio.includes(`aria-describedby="${noteId ?? ""}"`),
    );
    expect(described).toHaveLength(2);
  });

  it("THM-4: shows no group where no editor theme is offered", () => {
    expect(markup()).not.toContain(EDITOR_WORDS.title);
  });
});
