// design-tokens.test.ts: the contrast guarantees of SPEC Section 8.12 in both themes and every colour theme: inks on
// fills, text, accents, destructive, and the current-time line on every surface, initials on accents, the stylesheet.

import { describe, expect, it } from "vitest";
import { contrastRatio, overlay } from "./color";
import {
  ACCENTS,
  ACCENT_PALETTE,
  BRAND,
  CHECKED_PALETTE_NAMES,
  DARK,
  EDITOR_PALETTE_NAMES,
  DESTRUCTIVE_TINT,
  LARGE_TEXT_CONTRAST,
  LIGHT,
  MEMBER_COLORS,
  PALETTES,
  PALETTE_NAMES,
  ROW_HOVER_TINT,
  TEXT_CONTRAST,
  seasonOf,
  avatarInitialColor,
  designTokensCss,
  destructiveColor,
  memberPalette,
  type Theme,
} from "./design-tokens";

const themes: Theme[] = ["light", "dark"];

describe.each(themes)("the %s theme", (theme) => {
  const colors = theme === "dark" ? DARK : LIGHT;
  const palette = memberPalette(theme);

  it.each(MEMBER_COLORS)("MEM-2: %s ink reads on its fill at 4.5:1", (name) => {
    const { ink, fill } = palette[name];
    expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("has distinct fills and accents for the twelve members", () => {
    expect(new Set(MEMBER_COLORS.map((name) => palette[name].fill)).size).toBe(12);
    expect(new Set(MEMBER_COLORS.map((name) => palette[name].accent)).size).toBe(12);
  });

  it.each([
    ["--text", "--bg"],
    ["--text", "--surface"],
    ["--text", "--surface-muted"],
    ["--text-muted", "--bg"],
    ["--text-muted", "--surface"],
    // shadcn puts muted text on the muted surface (inactive tabs, descriptions in muted panels).
    ["--text-muted", "--surface-muted"],
    ["--on-accent", "--accent"],
  ])("%s reads on %s at 4.5:1", (foreground, background) => {
    const value = (token: string): string => {
      switch (token) {
        case "--text":
          return colors.text;
        case "--text-muted":
          return colors.textMuted;
        case "--on-accent":
          return colors.onAccent;
        case "--bg":
          return colors.bg;
        case "--surface":
          return colors.surface;
        case "--surface-muted":
          return colors.surfaceMuted;
        default:
          return colors.accent;
      }
    };
    expect(contrastRatio(value(foreground), value(background))).toBeGreaterThanOrEqual(
      TEXT_CONTRAST,
    );
  });

  // The canvas draws the current time in the line's colour as well as the line, so it is held to the text threshold.
  it("the current-time colour reads on the page and both surfaces at 4.5:1", () => {
    for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
      expect(contrastRatio(colors.now, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  // A delete button is the destructive colour on its own tint (Maia's bg-destructive/10, or /20 in dark), and it sits
  // on the page and in cards: the dark tint over the lighter dark surface once took its label to 4.34:1.
  it("the destructive colour reads as text on every surface, and on its button's tint, at 4.5:1", () => {
    const destructive = destructiveColor(theme);
    for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
      expect(contrastRatio(destructive, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
    for (const surface of [colors.bg, colors.surface]) {
      const tint = overlay(destructive, DESTRUCTIVE_TINT[theme], surface);
      expect(contrastRatio(destructive, tint)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  // Avatars show an initial in large bold type, so the large-text threshold applies.
  it.each(MEMBER_COLORS)("an initial on the %s accent reads at 3:1", (name) => {
    const swatch = palette[name];
    const initial = avatarInitialColor(swatch);
    expect(["#FFFFFF", swatch.ink, LIGHT.text]).toContain(initial);
    expect(contrastRatio(initial, swatch.accent)).toBeGreaterThanOrEqual(LARGE_TEXT_CONTRAST);
  });
});

describe.each(themes)("THM-1: the accents in the %s theme", (theme) => {
  const colors = theme === "dark" ? DARK : LIGHT;

  it.each(ACCENTS)(
    "%s: its text reads on it, and it reads as text on every surface, at 4.5:1",
    (name) => {
      const { accent, onAccent } = ACCENT_PALETTE[name][theme];
      expect(contrastRatio(onAccent, accent)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
        expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      }
    },
  );

  it("starts from the theme's own teal", () => {
    expect(ACCENT_PALETTE.teal[theme]).toEqual({
      accent: colors.accent,
      onAccent: colors.onAccent,
    });
  });
});

describe("the dark palette", () => {
  it("is derived from the light one: a tint of each accent over the dark surface, with the accent unchanged", () => {
    const light = memberPalette("light");
    const dark = memberPalette("dark");
    for (const name of MEMBER_COLORS) {
      expect(dark[name].accent).toBe(light[name].accent);
      expect(dark[name].fill).not.toBe(light[name].fill);
      // Fills stay close to the surface so the dark theme reads as dark.
      expect(contrastRatio(dark[name].fill, DARK.surface)).toBeLessThan(2);
    }
  });
});

describe("designTokensCss", () => {
  // The mark is Lantern's, not the household's: no accent or colour theme recolours it (#337).
  it("carries the brand's colours in each theme, and no accent rule touches them", () => {
    const css = designTokensCss();
    const [, light, dark] = css.split("\n");
    expect(light).toContain(
      `--lantern:${BRAND.light.lantern};--lantern-flame:${BRAND.light.flame};`,
    );
    expect(dark).toContain(`--lantern:${BRAND.dark.lantern};--lantern-flame:${BRAND.dark.flame};`);
    for (const rule of css.split("\n").slice(3)) expect(rule).not.toContain("--lantern");
  });

  it("declares the scale on :root, the light theme on :root and data-theme=light, and dark under data-theme=dark", () => {
    const css = designTokensCss();
    const [scale, light, dark] = css.split("\n");
    expect(light).toMatch(/^:root,\[data-theme="light"\]\{color-scheme:light;--bg:#F7F6F2;/);
    expect(dark).toMatch(/^\[data-theme="dark"\]\{color-scheme:dark;--bg:#15171A;/);
    for (const name of MEMBER_COLORS) {
      for (const part of ["fill", "ink", "accent"]) {
        expect(light).toContain(`--member-${name}-${part}:`);
        expect(dark).toContain(`--member-${name}-${part}:`);
      }
    }
    expect(scale).toMatch(/^:root\{--radius-card:0.875rem;/);
    // Every accent but teal overrides both themes, inside a themed wrapper too.
    expect(css).toContain(
      `[data-accent="blue"],[data-accent="blue"] [data-theme="light"]{--accent:#1D4ED8;`,
    );
    expect(css).toContain(
      `[data-accent="blue"][data-theme="dark"],[data-accent="blue"] [data-theme="dark"]{`,
    );
    expect(css).not.toContain(`[data-accent="teal"]`);
    expect(scale).toContain("--type-date:1.5rem;");
    // Headings carry their weight and tracking with their size, so a heading needs only its type class.
    expect(scale).toContain("--type-title-weight:800;");
    expect(scale).toContain("--type-date-tracking:-0.02em;");
    expect(scale).toContain("--motion-fast:150ms;");
    // The switch's field, the current-time line, and the destructive colour ride with each theme.
    for (const [theme, colors] of [
      [light, LIGHT],
      [dark, DARK],
    ] as const) {
      expect(theme).toContain(`--field:${colors.field};`);
      expect(theme).toContain(`--now:${colors.now};`);
    }
    expect(light).toContain(`--danger:${destructiveColor("light")};`);
    expect(dark).toContain(`--danger:${destructiveColor("dark")};`);
  });
});

// The editor themes (#1914) are kept true to their published schemes, not to WCAG, so only the others are held to it.
describe.each(CHECKED_PALETTE_NAMES)("THM-4: the %s colour theme", (name) => {
  const { scheme, colors } = PALETTES[name];

  it("reads: text and muted text on every surface at 4.5:1", () => {
    for (const text of [colors.text, colors.textMuted]) {
      for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
        expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      }
    }
  });

  it("keeps its base theme's current-time and destructive colours readable on every surface", () => {
    const base = scheme === "dark" ? DARK : LIGHT;
    const destructive = destructiveColor(scheme);
    for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
      expect(contrastRatio(base.now, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      expect(contrastRatio(destructive, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
    for (const surface of [colors.bg, colors.surface]) {
      const tint = overlay(destructive, DESTRUCTIVE_TINT[scheme], surface);
      expect(contrastRatio(destructive, tint)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  it.each(ACCENTS)("keeps the %s accent readable as text on every surface at 4.5:1", (accent) => {
    for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
      expect(contrastRatio(ACCENT_PALETTE[accent][scheme].accent, surface)).toBeGreaterThanOrEqual(
        TEXT_CONTRAST,
      );
    }
  });
});

describe.each(PALETTE_NAMES)("THM-4: the %s colour theme in the stylesheet", (name) => {
  it("is there, after the base themes", () => {
    const { colors } = PALETTES[name];
    const css = designTokensCss();
    expect(css).toContain(`[data-palette="${name}"]{--bg:${colors.bg};`);
    expect(css.indexOf(`[data-palette="${name}"]`)).toBeGreaterThan(
      css.indexOf('[data-theme="dark"]{'),
    );
  });
});

describe("THM-4: the editor themes (#1914)", () => {
  it("are the only colour themes left out of the contrast checks, each dark with its own accent", () => {
    expect(PALETTE_NAMES.filter((name) => !CHECKED_PALETTE_NAMES.includes(name))).toEqual([
      ...EDITOR_PALETTE_NAMES,
    ]);
    for (const name of EDITOR_PALETTE_NAMES) {
      expect(PALETTES[name].scheme).toBe("dark");
      expect(PALETTES[name].accent).toBeDefined();
    }
  });
});

/** The colour themes that bring an accent of their own (Nora Borealis's pink, #1660). */
const OWN_ACCENTS = PALETTE_NAMES.flatMap((name) => {
  const { colors, accent } = PALETTES[name];
  return accent === undefined ? [] : [{ name, colors, accent }];
});

describe.each(OWN_ACCENTS)(
  "THM-4: the $name colour theme's own accent",
  ({ name, colors, accent }) => {
    // An editor theme's accent is its scheme's own, not held to contrast (#1914); its rule must still win.
    it.runIf(CHECKED_PALETTE_NAMES.includes(name))(
      "reads: its text on it, and it as text on every surface, at 4.5:1",
      () => {
        expect(contrastRatio(accent.onAccent, accent.accent)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        for (const surface of [colors.bg, colors.surface, colors.surfaceMuted]) {
          expect(contrastRatio(accent.accent, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        }
      },
    );

    // Each household accent's rule matches `<html>` as `[data-accent="…"]` or `[data-accent="…"][data-theme]`, and a
    // preview inside the page as `[data-accent="…"] [data-theme]`. The theme's own needs a selector as specific for each,
    // later in the sheet, or a household that chose blue would get blue buttons on a pink page.
    it("wins over the household's: a rule as specific as each accent rule, after all of them", () => {
      const lines = designTokensCss().split("\n");
      const on = `[data-palette="${name}"]`;
      const own = lines.findIndex((line) =>
        line.startsWith(`${on},[data-accent]${on},[data-accent] ${on}{`),
      );
      expect(lines[own]).toContain(`{--accent:${accent.accent};--on-accent:${accent.onAccent};}`);
      const household = lines.flatMap((line, index) =>
        line.startsWith("[data-accent=") ? [index] : [],
      );
      expect(household.length).toBeGreaterThan(0);
      for (const index of household) expect(own).toBeGreaterThan(index);
    });
  },
);

describe("THM-4: seasonOf", () => {
  it("follows the meteorological seasons, a half year apart across the equator", () => {
    const north = Array.from({ length: 12 }, (_, index) => seasonOf(index + 1, false));
    expect(north).toEqual([
      "winter",
      "winter",
      "spring",
      "spring",
      "spring",
      "summer",
      "summer",
      "summer",
      "autumn",
      "autumn",
      "autumn",
      "winter",
    ]);
    const south = Array.from({ length: 12 }, (_, index) => seasonOf(index + 1, true));
    expect(south).toEqual([
      "summer",
      "summer",
      "autumn",
      "autumn",
      "autumn",
      "winter",
      "winter",
      "winter",
      "spring",
      "spring",
      "spring",
      "summer",
    ]);
  });
});

describe("THM-1: a native select's open list", () => {
  // #1795: the options drew light text on the browser's white list in a dark theme. They take the popover's colours,
  // the surface and the text (globals.css), which must read in both themes and every colour theme.
  it("reads: its options' text on their background at 4.5:1, in both themes and every colour theme", () => {
    const schemes = [LIGHT, DARK, ...CHECKED_PALETTE_NAMES.map((name) => PALETTES[name].colors)];
    for (const colors of schemes) {
      expect(contrastRatio(colors.text, colors.surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });
});

// #1912: a highlighted row is the household accent tinted over the card's surface, so it differs from both stripes;
// the row's text and muted text (a memo, a caption, a split's "of £100.00") must still read on it.
describe("a highlighted row's tint", () => {
  const schemes = [
    {
      name: "light",
      colors: LIGHT,
      accents: ACCENTS.map((accent) => ACCENT_PALETTE[accent].light.accent),
    },
    {
      name: "dark",
      colors: DARK,
      accents: ACCENTS.map((accent) => ACCENT_PALETTE[accent].dark.accent),
    },
    ...CHECKED_PALETTE_NAMES.map((name) => {
      const palette = PALETTES[name];
      return {
        name,
        colors: palette.colors,
        // A colour theme with its own accent wears it whatever the household chose.
        accents:
          palette.accent === undefined
            ? ACCENTS.map((accent) => ACCENT_PALETTE[accent][palette.scheme].accent)
            : [palette.accent.accent],
      };
    }),
  ];

  it.each(schemes)(
    "reads: text and muted text on it at 4.5:1 in $name with every accent",
    ({ colors, accents }) => {
      for (const accent of accents) {
        const tint = overlay(accent, ROW_HOVER_TINT, colors.surface);
        for (const text of [colors.text, colors.textMuted]) {
          expect(contrastRatio(text, tint)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        }
      }
    },
  );

  it.each(schemes)("differs from both stripes in $name", ({ colors, accents }) => {
    for (const accent of accents) {
      const tint = overlay(accent, ROW_HOVER_TINT, colors.surface);
      expect(tint.toLowerCase()).not.toBe(colors.surface.toLowerCase());
      expect(tint.toLowerCase()).not.toBe(colors.surfaceMuted.toLowerCase());
    }
  });
});
