// design-tokens.ts: the design tokens of SPEC Section 8.12 as values (for code) and as CSS custom properties (for
// styles), in both themes.

// The dark theme's member colours are derived here, not hand-picked, so the contrast tests in design-tokens.test.ts are
// the one place that decides whether the palette is acceptable.

import { contrastRatio, mix, overlay } from "./color";

/** The themes a page can render in. `auto` (the OS setting) resolves to one of these before paint. */
export type Theme = "light" | "dark";

/** The twelve member colours (MEM-2), in palette order. The `MemberColor` enum in the database uses the same names. */
export const MEMBER_COLORS = [
  "coral",
  "tangerine",
  "sunflower",
  "lime",
  "mint",
  "teal",
  "sky",
  "periwinkle",
  "lavender",
  "orchid",
  "rose",
  "slate",
] as const;

export type MemberColor = (typeof MEMBER_COLORS)[number];

/** One member colour: the fill behind event blocks and column headers, the ink for text on that fill, and the accent for avatars, checks, and dots. */
export interface MemberSwatch {
  readonly fill: string;
  readonly ink: string;
  readonly accent: string;
}

/** The light-theme palette, as SPEC Section 8.12 gives it. */
export const MEMBER_PALETTE_LIGHT: Readonly<Record<MemberColor, MemberSwatch>> = {
  coral: { fill: "#FFE1DC", ink: "#9A2B1B", accent: "#F0624D" },
  tangerine: { fill: "#FFE8CC", ink: "#8A4300", accent: "#F28C28" },
  sunflower: { fill: "#FFF3BF", ink: "#7A5A00", accent: "#E8B500" },
  lime: { fill: "#E9F5C9", ink: "#4B6300", accent: "#8DB600" },
  mint: { fill: "#D3F4E4", ink: "#0B6B45", accent: "#2EB67D" },
  teal: { fill: "#CFF1F1", ink: "#0A6363", accent: "#14A3A3" },
  sky: { fill: "#D8ECFF", ink: "#0B4F8A", accent: "#2F8FE5" },
  periwinkle: { fill: "#E1E4FF", ink: "#3640A3", accent: "#5C6BE0" },
  lavender: { fill: "#ECE1FF", ink: "#5B2DA6", accent: "#8B5CF6" },
  orchid: { fill: "#F8DDF4", ink: "#862A7B", accent: "#C04FB5" },
  rose: { fill: "#FFDDE8", ink: "#9B1F4F", accent: "#E2487A" },
  slate: { fill: "#E3E8EE", ink: "#364152", accent: "#64748B" },
};

/** The colours of one theme that aren't member colours. */
export interface ThemeColors {
  /** Page background. */
  readonly bg: string;
  /** Cards, modals, columns. */
  readonly surface: string;
  /** Grid lines, empty cells, inactive chips. */
  readonly surfaceMuted: string;
  /** Primary text. */
  readonly text: string;
  /** Secondary text, hour labels. */
  readonly textMuted: string;
  /** Household accent (buttons, links, focus): the theme's own until Settings → Household sets one (`data-accent`). */
  readonly accent: string;
  /** Text on the accent. */
  readonly onAccent: string;
  /** The shadow of the one elevation level. */
  readonly shadow: string;
  /**
   * The shadow of a control floating over the screen, the quick-add button: deeper than the elevation's, so it stands
   * off whatever scrolls under it. Colour themes keep their base theme's, since theirs is a hairline.
   */
  readonly raised: string;
  /** Hairlines: card and input borders, grid lines, separators. Not text, so not contrast-tested. */
  readonly border: string;
  /** Filled controls: the track of a switch that is off. Not text, so not contrast-tested. */
  readonly field: string;
  /** The current-time line on the calendar's time grid. */
  readonly now: string;
}

/**
 * The light theme, from the design canvas (docs/decisions/214-canvas-look.md): a warm off-white page,
 * white cards, warm greys, near-black text with a blue cast, and Lantern's teal as the accent.
 */
export const LIGHT: ThemeColors = {
  bg: "#F7F6F2",
  surface: "#FFFFFF",
  surfaceMuted: "#EFEDE7",
  text: "#1F2328",
  textMuted: "#5B616B",
  accent: "#0F766E",
  onAccent: "#FFFFFF",
  shadow: "0 1px 2px rgb(0 0 0 / 0.06), 0 8px 24px rgb(0 0 0 / 0.08)",
  raised: "0 2px 4px rgb(0 0 0 / 0.14), 0 6px 16px rgb(0 0 0 / 0.2)",
  border: "rgb(31 35 40 / 0.09)",
  field: "#E9E7E1",
  now: "#C4302B",
};

/** The dark theme, from the same canvas: blue-grey charcoals with the lighter teal; every pair passes as in light. */
export const DARK: ThemeColors = {
  bg: "#15171A",
  surface: "#1E2126",
  surfaceMuted: "#2A2E34",
  text: "#E6E8EB",
  textMuted: "#A6ADB7",
  accent: "#2DD4BF",
  onAccent: "#0B2E2B",
  shadow: "0 1px 2px rgb(0 0 0 / 0.4), 0 8px 24px rgb(0 0 0 / 0.4)",
  raised: "0 2px 4px rgb(0 0 0 / 0.5), 0 6px 16px rgb(0 0 0 / 0.6)",
  border: "rgb(255 255 255 / 0.08)",
  field: "#30353C",
  now: "#FF7A72",
};

/** Lantern's own colours: the mark's body, its flame, the window behind the flame, and the glow around it. */
export interface BrandColors {
  readonly lantern: string;
  readonly flame: string;
  readonly window: string;
  readonly glow: string;
}

/**
 * The brand (direction A, "Warm light", chosen on 2026-10-20; docs/decisions/337-brand.md): the lantern in Lantern's
 * teal with an amber flame. Fixed, unlike `accent`, which is the household's, so the mark looks the same in every
 * household and colour theme. On dark grounds the lantern takes the lighter teal and the flame the lighter amber.
 */
export const BRAND: Readonly<Record<Theme, BrandColors>> = {
  light: {
    lantern: "#0F766E",
    flame: "#F59E0B",
    window: "#FFF7E8",
    glow: "rgb(251 191 36 / 0.22)",
  },
  dark: { lantern: "#2DD4BF", flame: "#FBBF24", window: "#2A2420", glow: "rgb(251 191 36 / 0.12)" },
};

/**
 * The neutral colours a colour theme replaces (THM-4). The accent stays the household's, unless the theme brings its
 * own (`Palette.accent`), and the current-time line and the raised shadow the base theme's; a colour theme's field is
 * its hairline, which is opaque in the light ones.
 */
export type PaletteColors = Omit<ThemeColors, "accent" | "onAccent" | "field" | "now" | "raised">;

/** The seasons, in calendar order from spring; each is a colour theme of its own (THM-4). */
export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;

export type Season = (typeof SEASONS)[number];

/**
 * The editor themes (THM-4, #1914): dark themes after code editors' colour schemes, each with its own accent. Unlike
 * every other theme they aren't held to the contrast guarantees (`contrastChecked: false`), and wherever a theme is
 * chosen they're grouped apart and say so.
 */
export const EDITOR_PALETTE_NAMES = [
  "solarized",
  "midnight",
  "dracula",
  "nord",
  "gruvbox",
  "tokyonight",
] as const;

/**
 * The colour themes beyond light and dark (THM-4), each built on one of them: the light ones, the dark ones, the
 * seasons', then the editor themes.
 */
export const PALETTE_NAMES = [
  "linen",
  "sage",
  "nora",
  "harbor",
  "dusk",
  "contrast",
  ...SEASONS,
  ...EDITOR_PALETTE_NAMES,
] as const;

export type PaletteName = (typeof PALETTE_NAMES)[number];

/**
 * A colour theme: the light or dark theme it builds on (member colours, accents, `dark:` utilities), its neutrals, and
 * for a theme that is a colour all over, its own accent, which wins over the household's.
 */
export interface Palette {
  readonly scheme: Theme;
  readonly colors: PaletteColors;
  readonly accent?: AccentSwatch;
  /**
   * False for a theme kept true to a published scheme rather than to WCAG's contrast (the editor themes, #1914): the
   * contrast tests leave it out, and the theme picker groups it apart with a line saying so. Checked when left out.
   */
  readonly contrastChecked?: false;
}

/**
 * The colour themes (THM-4). Each keeps its base theme's member colours and accents and changes the neutrals. Lantern's
 * own: a warm linen and a sage light one, a teal night and a warm amber-brown dusk (tuned to the brand's teal lantern
 * and amber flame on 2026-10-20, docs/decisions/337-brand.md), a high-contrast one on pure black (#810), and a light
 * one for each season, tinted green, sand, russet, and ice. Nora Borealis (#1660), the pink one named after Nora,
 * brings its own pink accent too, since a pink page with the household's teal buttons isn't a pink theme. For these
 * the contrast tests check text on every surface, and every accent on the surfaces, at 4.5:1; the accents are what
 * keep the light tints this gentle.
 *
 * Then the editor themes (#1914; docs/decisions/1914-editor-themes.md): Solarized Dark, Lantern's own Midnight, Dracula,
 * Nord, Gruvbox Dark, and Tokyo Night, each from its published scheme (all MIT), with its own accent as Nora has. They
 * keep their schemes' own colours, whatever the contrast, so they're `contrastChecked: false`: no contrast test reads them, and the picker says so beside them.
 */
export const PALETTES: Readonly<Record<PaletteName, Palette>> = {
  linen: {
    scheme: "light",
    colors: {
      bg: "#FBF8F3",
      surface: "#FFFDF9",
      surfaceMuted: "#F7F4EE",
      text: "#1C1917",
      textMuted: "#665D55",
      shadow: "0 1px 2px rgb(68 52 32 / 0.08)",
      border: "#E7DFD3",
    },
  },
  sage: {
    scheme: "light",
    colors: {
      bg: "#F5F7F2",
      surface: "#FFFFFF",
      surfaceMuted: "#EEF2EA",
      text: "#13201A",
      textMuted: "#55605A",
      shadow: "0 1px 2px rgb(32 44 28 / 0.06)",
      border: "#D9E1D3",
    },
  },
  // Nora Borealis (#1660): the aurora's pinks. A blush page, near-white cards, plum text, and Tailwind's pink 700 as
  // its own accent, under white. The page and the muted surface are as pink as they can be while every household
  // accent still reads on them, though Nora's own accent replaces them.
  nora: {
    scheme: "light",
    colors: {
      bg: "#FFEBF3",
      surface: "#FFF8FB",
      surfaceMuted: "#FFE7F1",
      text: "#2A0E1D",
      textMuted: "#74495E",
      shadow: "0 1px 2px rgb(131 24 67 / 0.08)",
      border: "#F5D0DF",
    },
    accent: { accent: "#BE185D", onAccent: "#FFFFFF" },
  },
  harbor: {
    scheme: "dark",
    colors: {
      bg: "#0C1517",
      surface: "#13201F",
      surfaceMuted: "#1B2C2B",
      text: "#EEF6F5",
      textMuted: "#A3B8B6",
      shadow: "0 1px 2px rgb(0 0 0 / 0.45)",
      border: "rgb(163 184 182 / 0.16)",
    },
  },
  dusk: {
    scheme: "dark",
    colors: {
      bg: "#17130F",
      surface: "#211B16",
      surfaceMuted: "#2C241D",
      text: "#F8F1E9",
      textMuted: "#BDAC9A",
      shadow: "0 1px 2px rgb(0 0 0 / 0.45)",
      border: "rgb(189 172 154 / 0.16)",
    },
  },
  // High contrast (#810): a black page, white text, and hairlines four times the dark theme's. A dark shadow can't show
  // on black, so the one elevation level is a light edge instead.
  contrast: {
    scheme: "dark",
    colors: {
      bg: "#000000",
      surface: "#141414",
      surfaceMuted: "#262626",
      text: "#FFFFFF",
      textMuted: "#D4D4D4",
      shadow: "0 0 0 1px rgb(255 255 255 / 0.4)",
      border: "rgb(255 255 255 / 0.4)",
    },
  },
  spring: {
    scheme: "light",
    colors: {
      bg: "#F8FBF5",
      surface: "#FFFFFF",
      surfaceMuted: "#F3F8EF",
      text: "#14200F",
      textMuted: "#55614E",
      shadow: "0 1px 2px rgb(40 72 24 / 0.06)",
      border: "#DCE8D3",
    },
  },
  summer: {
    scheme: "light",
    colors: {
      bg: "#FDFAF2",
      surface: "#FFFEFA",
      surfaceMuted: "#F9F5EA",
      text: "#231C0B",
      textMuted: "#685D44",
      shadow: "0 1px 2px rgb(88 68 20 / 0.07)",
      border: "#EDE4CC",
    },
  },
  autumn: {
    scheme: "light",
    colors: {
      bg: "#FCF7F2",
      surface: "#FFFCF9",
      surfaceMuted: "#F9F4EE",
      text: "#24160E",
      textMuted: "#6C594B",
      shadow: "0 1px 2px rgb(96 52 24 / 0.07)",
      border: "#EDDFD2",
    },
  },
  winter: {
    scheme: "light",
    colors: {
      bg: "#F6F9FC",
      surface: "#FFFFFF",
      surfaceMuted: "#F1F5F9",
      text: "#0E1A26",
      textMuted: "#51606E",
      shadow: "0 1px 2px rgb(24 48 72 / 0.06)",
      border: "#D9E2EC",
    },
  },
  // Solarized Dark (Ethan Schoonover, MIT): base03 page, base02 cards, base1 text, base01 muted, and blue.
  solarized: {
    scheme: "dark",
    contrastChecked: false,
    colors: {
      bg: "#002B36",
      surface: "#073642",
      surfaceMuted: "#133E4A",
      text: "#93A1A1",
      textMuted: "#586E75",
      shadow: "0 1px 2px rgb(0 0 0 / 0.45)",
      border: "rgb(147 161 161 / 0.16)",
    },
    accent: { accent: "#268BD2", onAccent: "#FDF6E3" },
  },
  // Midnight, Lantern's own: a near-black blue page, deep navy cards, cool off-white text, and a soft periwinkle.
  midnight: {
    scheme: "dark",
    contrastChecked: false,
    colors: {
      bg: "#0B1020",
      surface: "#121A2E",
      surfaceMuted: "#1A2440",
      text: "#E6EBF5",
      textMuted: "#9AA6C2",
      shadow: "0 1px 2px rgb(0 0 0 / 0.5)",
      border: "rgb(154 166 194 / 0.16)",
    },
    accent: { accent: "#7C9CFF", onAccent: "#0B1020" },
  },
  // Dracula (MIT): its darker background as the page, Background cards, Current Line muted, Foreground, Comment, Purple.
  dracula: {
    scheme: "dark",
    contrastChecked: false,
    colors: {
      bg: "#21222C",
      surface: "#282A36",
      surfaceMuted: "#44475A",
      text: "#F8F8F2",
      textMuted: "#6272A4",
      shadow: "0 1px 2px rgb(0 0 0 / 0.45)",
      border: "rgb(98 114 164 / 0.3)",
    },
    accent: { accent: "#BD93F9", onAccent: "#282A36" },
  },
  // Nord (Arctic Ice Studio, MIT): Polar Night nord0 to nord2, Snow Storm nord6 and nord4, Frost nord8.
  nord: {
    scheme: "dark",
    contrastChecked: false,
    colors: {
      bg: "#2E3440",
      surface: "#3B4252",
      surfaceMuted: "#434C5E",
      text: "#ECEFF4",
      textMuted: "#D8DEE9",
      shadow: "0 1px 2px rgb(0 0 0 / 0.35)",
      border: "rgb(216 222 233 / 0.14)",
    },
    accent: { accent: "#88C0D0", onAccent: "#2E3440" },
  },
  // Gruvbox Dark (Pavel Pertsev, MIT): bg0_h page, bg0 cards, bg1 muted, fg1 text, fg4 muted, and yellow.
  gruvbox: {
    scheme: "dark",
    contrastChecked: false,
    colors: {
      bg: "#1D2021",
      surface: "#282828",
      surfaceMuted: "#3C3836",
      text: "#EBDBB2",
      textMuted: "#A89984",
      shadow: "0 1px 2px rgb(0 0 0 / 0.45)",
      border: "rgb(168 153 132 / 0.2)",
    },
    accent: { accent: "#FABD2F", onAccent: "#282828" },
  },
  // Tokyo Night (enkia, MIT): its darker background as the page, Night's background, bg_highlight, fg, fg_dark, blue.
  tokyonight: {
    scheme: "dark",
    contrastChecked: false,
    colors: {
      bg: "#16161E",
      surface: "#1A1B26",
      surfaceMuted: "#292E42",
      text: "#C0CAF5",
      textMuted: "#A9B1D6",
      shadow: "0 1px 2px rgb(0 0 0 / 0.45)",
      border: "rgb(169 177 214 / 0.14)",
    },
    accent: { accent: "#7AA2F7", onAccent: "#1A1B26" },
  },
};

/** The colour themes the contrast tests hold to WCAG AA: every one but the editor themes (#1914). */
export const CHECKED_PALETTE_NAMES: readonly PaletteName[] = PALETTE_NAMES.filter(
  (name) => PALETTES[name].contrastChecked !== false,
);

/**
 * Whether a theme is one of the editor themes, which aren't held to the contrast guarantees and are grouped apart
 * wherever a theme is chosen (#1914).
 *
 * @param choice - A theme choice, or anything else a picker offers.
 * @returns True for an editor theme.
 */
export function isEditorTheme(choice: string | null): boolean {
  return EDITOR_PALETTE_NAMES.some((name) => name === choice);
}

/**
 * The season on a day, meteorologically: spring is March to May in the north and September to November in the south,
 * and so on round the year. Whole months, so a theme changes on the 1st, not on an equinox.
 *
 * @param month - The month, 1 to 12.
 * @param southern - Whether the household is south of the equator.
 * @returns The season.
 */
export function seasonOf(month: number, southern: boolean): Season {
  // March, April, and May are 0 (spring) in the north; the south is six months on.
  const shifted = (month - 3 + (southern ? 6 : 0) + 12) % 12;
  return SEASONS[Math.floor(shifted / 3)] ?? "winter";
}

/** Every theme a person, a household, or a display can choose (THM-1, THM-4). */
export const THEME_CHOICES = ["light", "dark", ...PALETTE_NAMES] as const;

export type ThemeChoice = (typeof THEME_CHOICES)[number];

/**
 * The light or dark theme a choice builds on.
 *
 * @param choice - A theme choice.
 * @returns `light` or `dark`.
 */
export function schemeOf(choice: ThemeChoice): Theme {
  return choice === "light" || choice === "dark" ? choice : PALETTES[choice].scheme;
}

/** The household accents (THM-1, SPEC 8.12's configurable accent), teal first as the default. */
export const ACCENTS = ["teal", "blue", "violet", "rose", "orange", "green"] as const;

export type Accent = (typeof ACCENTS)[number];

/** An accent in one theme: the colour of primary buttons, links, focus rings, and today's date, and text on it. */
export interface AccentSwatch {
  readonly accent: string;
  readonly onAccent: string;
}

/**
 * Each accent in both themes: Tailwind's 700 shade under white text in light, its 400 shade under a near-black of
 * the same hue in dark. Teal is the LIGHT and DARK themes' own accent. The contrast tests check each pair, and each
 * accent as text on the surfaces, at 4.5:1. Light orange and green are a shade darker than Tailwind's 700 (`#C2410C`,
 * `#15803D`), the nearest that still read on the warm muted surface.
 */
export const ACCENT_PALETTE: Readonly<Record<Accent, { light: AccentSwatch; dark: AccentSwatch }>> =
  {
    teal: {
      light: { accent: "#0F766E", onAccent: "#FFFFFF" },
      dark: { accent: "#2DD4BF", onAccent: "#0B2E2B" },
    },
    blue: {
      light: { accent: "#1D4ED8", onAccent: "#FFFFFF" },
      dark: { accent: "#60A5FA", onAccent: "#0B1B3A" },
    },
    violet: {
      light: { accent: "#6D28D9", onAccent: "#FFFFFF" },
      dark: { accent: "#A78BFA", onAccent: "#1E1036" },
    },
    rose: {
      light: { accent: "#BE123C", onAccent: "#FFFFFF" },
      dark: { accent: "#FB7185", onAccent: "#3B0A16" },
    },
    orange: {
      light: { accent: "#C0400C", onAccent: "#FFFFFF" },
      dark: { accent: "#FB923C", onAccent: "#3A1604" },
    },
    green: {
      light: { accent: "#147C3B", onAccent: "#FFFFFF" },
      dark: { accent: "#4ADE80", onAccent: "#052E16" },
    },
  };

/** How much of the accent shows through a dark fill: enough to tell members apart, not so much that ink can't reach 4.5:1 on it. */
const DARK_FILL_OPACITY = 0.22;

/**
 * How much of the household accent tints a highlighted row over the card's surface (#1912): `bg-row-hover`, mixed in
 * sRGB in globals.css. Unlike both of a striped table's stripes, the surface and the muted surface, and gentle enough
 * that the row's text and muted text still read at 4.5:1 in every theme, colour theme, and accent, which the token
 * tests check.
 */
export const ROW_HOVER_TINT = 0.12;

/** The contrast every ink must reach on its fill (WCAG AA, normal text). */
export const TEXT_CONTRAST = 4.5;

/** The contrast an avatar initial must reach on its accent: avatars are large, bold text, where AA asks for 3:1. */
export const LARGE_TEXT_CONTRAST = 3;

/**
 * Derives a member colour for the dark theme: the fill is the accent at low opacity over the dark surface, and the
 * ink is the light ink lightened (mixed towards white in small steps) until it reads on that fill.
 *
 * @param swatch - The light-theme swatch.
 * @returns The dark-theme swatch; the accent is unchanged.
 */
export function deriveDarkSwatch(swatch: MemberSwatch): MemberSwatch {
  const fill = overlay(swatch.accent, DARK_FILL_OPACITY, DARK.surface);
  let { ink } = swatch;
  for (let amount = 0; contrastRatio(ink, fill) < TEXT_CONTRAST && amount < 1; amount += 0.02) {
    ink = mix(swatch.ink, "#FFFFFF", amount);
  }
  return { fill, ink, accent: swatch.accent };
}

/** The dark-theme palette, derived from the light one. */
export const MEMBER_PALETTE_DARK: Readonly<Record<MemberColor, MemberSwatch>> = Object.fromEntries(
  MEMBER_COLORS.map((name) => [name, deriveDarkSwatch(MEMBER_PALETTE_LIGHT[name])]),
) as Record<MemberColor, MemberSwatch>;

/**
 * The palette of a theme.
 *
 * @param theme - Light or dark.
 * @returns The twelve swatches by name.
 */
export function memberPalette(theme: Theme): Readonly<Record<MemberColor, MemberSwatch>> {
  return theme === "dark" ? MEMBER_PALETTE_DARK : MEMBER_PALETTE_LIGHT;
}

/**
 * How much of the destructive colour tints a destructive button behind its label: shadcn's Maia draws it at 10% in
 * light and 20% in dark (`bg-destructive/10`, `dark:bg-destructive/20`).
 */
export const DESTRUCTIVE_TINT: Readonly<Record<Theme, number>> = { light: 0.1, dark: 0.2 };

/**
 * The destructive colour of a theme (shadcn's `--destructive`: delete buttons and error text). It starts from coral's
 * ink and moves away from the page in small steps (towards white in dark, black in light) until it reads at 4.5:1 as
 * text on the page and both surfaces, and as a button's label on its own tint over the page and the surface. Light's
 * ink already does. Dark's is derived to read on coral's fill, which is darker than the tint, so a delete button in a
 * card fell just short (4.34:1) until it was lightened here.
 *
 * @param theme - Light or dark.
 * @returns The colour, as hex.
 */
export function destructiveColor(theme: Theme): string {
  const colors = theme === "dark" ? DARK : LIGHT;
  const { ink } = memberPalette(theme).coral;
  const tint = DESTRUCTIVE_TINT[theme];
  const reads = (color: string): boolean =>
    [colors.bg, colors.surface, colors.surfaceMuted].every(
      (surface) => contrastRatio(color, surface) >= TEXT_CONTRAST,
    ) &&
    [colors.bg, colors.surface].every(
      (surface) => contrastRatio(color, overlay(color, tint, surface)) >= TEXT_CONTRAST,
    );
  const away = theme === "dark" ? "#FFFFFF" : "#000000";
  let color = ink;
  for (let amount = 0.02; !reads(color) && amount <= 1; amount += 0.02) {
    color = mix(ink, away, amount);
  }
  return color;
}

/**
 * The colour of an avatar initial on a member's accent: white, the member's ink, or the light theme's text colour,
 * whichever contrasts most. SPEC Section 8.12 names only white and ink, but on the mid-tone accents (sunflower, lime,
 * mint) neither reaches 3:1, while near-black does. Accents are the same in both themes, so the answer is too.
 *
 * @param swatch - The member's colours.
 * @returns The initial's colour, as hex.
 */
export function avatarInitialColor(swatch: MemberSwatch): string {
  const candidates = ["#FFFFFF", swatch.ink, LIGHT.text];
  return candidates.reduce((best, candidate) =>
    contrastRatio(candidate, swatch.accent) > contrastRatio(best, swatch.accent) ? candidate : best,
  );
}

/**
 * Tokens that don't change with the theme. Sizes are rem, so the display's scale and its font scale (DSP-2) enlarge
 * everything: the display multiplies the root by 1.5, which takes body text to 21 px and captions to 18 (DSP-6).
 */
export const SCALE = {
  // Cards and event cards share the canvas's 14 px; a short event block's corners shrink to half its height.
  radius: { card: "0.875rem", event: "0.875rem", pill: "9999px" },
  spacing: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 6: "24px", 8: "32px" },
  // At phone scale: the wordmark 32 px (the brand's "Lantern", docs/decisions/337-brand.md), date 24 px, section
  // titles 18, event titles 13, body 14, captions 12.
  type: {
    wordmark: "2rem",
    date: "1.5rem",
    title: "1.125rem",
    event: "0.8125rem",
    body: "0.875rem",
    caption: "0.75rem",
  },
  // The weight and tracking that come with a size, as on the canvas: dates and titles extra-bold and drawn a little
  // tighter, event titles bold. Body and caption text take the weight of where they are.
  typeWeight: { wordmark: 800, date: 800, title: 800, event: 700 },
  typeTracking: { wordmark: "-0.03em", date: "-0.02em", title: "-0.01em" },
  // Figtree's weights as Lantern uses them: 500 for secondary text, 600 for chips and buttons, 800 for headings.
  weight: { regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800 },
  // 150–250 ms ease-out transitions; celebrations at most 1.5 s. A phone's screen push or pop takes longer, on the
  // spring-like curve iOS's own navigation uses, quick to start and long to settle (docs/decisions/1625-phone-transitions.md).
  motion: {
    fast: "150ms",
    base: "200ms",
    slow: "250ms",
    navigate: "400ms",
    celebration: "1500ms",
    ease: "ease-out",
    spring: "cubic-bezier(0.32, 0.72, 0, 1)",
  },
} as const;

/**
 * The tokens of one theme as CSS custom-property declarations, without the selector.
 *
 * @param theme - Light or dark.
 * @returns Declarations such as `--bg:#F7F6F2;`, one per token and three per member colour.
 */
function themeDeclarations(theme: Theme): string {
  const colors = theme === "dark" ? DARK : LIGHT;
  const palette = memberPalette(theme);
  const lines = [
    `color-scheme:${theme};`,
    `--bg:${colors.bg};`,
    `--surface:${colors.surface};`,
    `--surface-muted:${colors.surfaceMuted};`,
    `--text:${colors.text};`,
    `--text-muted:${colors.textMuted};`,
    `--accent:${colors.accent};`,
    `--on-accent:${colors.onAccent};`,
    `--shadow:${colors.shadow};`,
    `--raised-shadow:${colors.raised};`,
    `--hairline:${colors.border};`,
    `--field:${colors.field};`,
    `--now:${colors.now};`,
    `--danger:${destructiveColor(theme)};`,
    `--lantern:${BRAND[theme].lantern};`,
    `--lantern-flame:${BRAND[theme].flame};`,
    `--lantern-window:${BRAND[theme].window};`,
    `--lantern-glow:${BRAND[theme].glow};`,
    // Each accent's colour in this theme, for the accent picker's swatches; `--accent` itself is the household's.
    ...ACCENTS.map((name) => `--accent-${name}:${ACCENT_PALETTE[name][theme].accent};`),
  ];
  for (const name of MEMBER_COLORS) {
    const { fill, ink, accent } = palette[name];
    lines.push(
      `--member-${name}-fill:${fill};`,
      `--member-${name}-ink:${ink};`,
      `--member-${name}-accent:${accent};`,
    );
  }
  return lines.join("");
}

/**
 * The colour themes as rules that follow the light and dark ones: `data-palette` (on `<html>`, beside the base theme's
 * `data-theme`) swaps the neutrals, with the hairline as the field, and leaves the member colours, the destructive
 * colour, the current-time line, and the accent (but see `paletteAccentRules`) to the base theme (THM-4).
 *
 * @returns One rule per colour theme.
 */
function paletteRules(): string[] {
  return PALETTE_NAMES.map((name) => {
    const { colors } = PALETTES[name];
    return (
      `[data-palette="${name}"]{--bg:${colors.bg};--surface:${colors.surface};` +
      `--surface-muted:${colors.surfaceMuted};--text:${colors.text};--text-muted:${colors.textMuted};` +
      `--shadow:${colors.shadow};--hairline:${colors.border};--field:${colors.border};}`
    );
  });
}

/**
 * The accents as rules that follow the theme rules: `data-accent` (on `<html>`, from the household) swaps the accent
 * pair for the theme in force. Each accent also covers a `data-theme` wrapper inside the page, which redeclares the
 * theme's own teal, as the gallery's light and dark panels do.
 *
 * @returns One rule per accent and theme; teal's are the theme's own values, so it has none.
 */
function accentRules(): string[] {
  return ACCENTS.filter((name) => name !== "teal").flatMap((name) => {
    const { light, dark } = ACCENT_PALETTE[name];
    const on = `[data-accent="${name}"]`;
    return [
      `${on},${on} [data-theme="light"]{--accent:${light.accent};--on-accent:${light.onAccent};}`,
      `${on}[data-theme="dark"],${on} [data-theme="dark"]{--accent:${dark.accent};--on-accent:${dark.onAccent};}`,
    ];
  });
}

/**
 * The accents colour themes bring of their own, as rules after the household's that match at least as specifically,
 * so they win: `[data-palette]` on `<html>` without a household accent, `[data-accent][data-palette]` on `<html>` with
 * one, and `[data-accent] [data-palette]` on a theme picker's preview inside a page with one. A preview of any other
 * theme redeclares its base theme's accent, so it still shows the household's, as that theme would.
 *
 * @returns One rule per colour theme with an accent of its own.
 */
function paletteAccentRules(): string[] {
  return PALETTE_NAMES.flatMap((name) => {
    const { accent } = PALETTES[name];
    if (accent === undefined) return [];
    const on = `[data-palette="${name}"]`;
    return [
      `${on},[data-accent]${on},[data-accent] ${on}{--accent:${accent.accent};--on-accent:${accent.onAccent};}`,
    ];
  });
}

/**
 * The whole token set as a stylesheet: light values on `:root` and under any `data-theme="light"`, dark values under
 * any `data-theme="dark"` (the theme script sets it on `html` before paint; the components gallery sets it on a
 * wrapper to show both themes at once), the colour themes' neutrals under `data-palette`, the household accent's
 * overrides after them, the accents colour themes bring of their own last, and the theme-independent scale on `:root`.
 *
 * @returns CSS, for a `<style>` element in the document head.
 */
export function designTokensCss(): string {
  const scale = [
    `--radius-card:${SCALE.radius.card};`,
    `--radius-event:${SCALE.radius.event};`,
    `--radius-pill:${SCALE.radius.pill};`,
    ...Object.entries(SCALE.spacing).map(([step, value]) => `--space-${step}:${value};`),
    ...Object.entries(SCALE.type).map(([name, value]) => `--type-${name}:${value};`),
    ...Object.entries(SCALE.typeWeight).map(
      ([name, value]) => `--type-${name}-weight:${String(value)};`,
    ),
    ...Object.entries(SCALE.typeTracking).map(
      ([name, value]) => `--type-${name}-tracking:${value};`,
    ),
    ...Object.entries(SCALE.motion).map(([name, value]) => `--motion-${name}:${value};`),
  ].join("");
  return [
    `:root{${scale}}`,
    `:root,[data-theme="light"]{${themeDeclarations("light")}}`,
    `[data-theme="dark"]{${themeDeclarations("dark")}}`,
    ...paletteRules(),
    ...accentRules(),
    ...paletteAccentRules(),
  ].join("\n");
}
