// units.ts: the units Lantern understands in recipes and on list items, and the quantity maths built on them:
// converting, choosing a unit to show, scaling, and formatting (docs/decisions/220-units.md).

import * as z from "zod";

/** What a unit measures. Each count unit (clove, can, ...) is its own kind: it converts only to itself. */
export type UnitKind = "mass" | "volume" | "count";

/** Which household setting a unit belongs to; count units belong to either. */
export type UnitSystem = "metric" | "imperial";

/** One unit: what it measures, its size in the base unit (g or ml; 1 for count units), and its system. */
export interface UnitInfo {
  readonly kind: UnitKind;
  readonly factor: number;
  readonly system: UnitSystem | "any";
}

const mass = (factor: number, system: UnitSystem): UnitInfo => ({ kind: "mass", factor, system });
const volume = (factor: number, system: UnitSystem): UnitInfo => ({
  kind: "volume",
  factor,
  system,
});
const count: UnitInfo = { kind: "count", factor: 1, system: "any" };

/**
 * Every unit, by its canonical code. US customary values throughout: a British pint or cup is close enough for a
 * shopping list, and one table keeps every conversion the same everywhere.
 */
export const UNITS = {
  g: mass(1, "metric"),
  kg: mass(1000, "metric"),
  mg: mass(0.001, "metric"),
  oz: mass(28.3495, "imperial"),
  lb: mass(453.592, "imperial"),
  ml: volume(1, "metric"),
  cl: volume(10, "metric"),
  dl: volume(100, "metric"),
  l: volume(1000, "metric"),
  tsp: volume(4.92892, "imperial"),
  tbsp: volume(14.7868, "imperial"),
  floz: volume(29.5735, "imperial"),
  cup: volume(236.588, "imperial"),
  pint: volume(473.176, "imperial"),
  quart: volume(946.353, "imperial"),
  gallon: volume(3785.41, "imperial"),
  clove: count,
  can: count,
  jar: count,
  package: count,
  packet: count,
  bunch: count,
  sprig: count,
  head: count,
  stalk: count,
  slice: count,
  piece: count,
  pinch: count,
  dash: count,
  handful: count,
  knob: count,
  stick: count,
  sheet: count,
  bag: count,
  bottle: count,
  box: count,
  cube: count,
  drop: count,
} as const satisfies Record<string, UnitInfo>;

export type UnitCode = keyof typeof UNITS;

/** The unit codes, in table order. */
export const UNIT_CODES = Object.keys(UNITS) as [UnitCode, ...UnitCode[]];

/** A unit code on the wire, such as `cup` or `g`. */
export const unitCodeSchema = z.enum(UNIT_CODES);

/**
 * The units a quantity may be shown in, smallest first, per kind and system. The rarer ones (mg, cl, dl, fl oz, pint)
 * are read but never chosen.
 */
const SHOWN: Readonly<
  Record<"mass" | "volume", Readonly<Record<UnitSystem, readonly [UnitCode, ...UnitCode[]]>>>
> = {
  mass: { metric: ["g", "kg"], imperial: ["oz", "lb"] },
  volume: { metric: ["ml", "l"], imperial: ["tsp", "tbsp", "cup", "quart", "gallon"] },
};

/**
 * Whether quantities in two units can be added together: mass with mass, volume with volume, and a count unit only
 * with itself. Volume never converts to mass, which would need each ingredient's density.
 *
 * @param from - One unit.
 * @param to - The other.
 * @returns True when they convert.
 */
export function compatible(from: UnitCode, to: UnitCode): boolean {
  if (from === to) return true;
  const { kind } = UNITS[from];
  return kind !== "count" && kind === UNITS[to].kind;
}

/**
 * Converts a quantity between compatible units.
 *
 * @param qty - The quantity in `from`.
 * @param from - Its unit.
 * @param to - The unit wanted.
 * @returns The quantity in `to`, or null when the units don't convert.
 */
export function convert(qty: number, from: UnitCode, to: UnitCode): number | null {
  if (!compatible(from, to)) return null;
  return (qty * UNITS[from].factor) / UNITS[to].factor;
}

/**
 * The unit to show an amount in: the largest of the system's usual units for the kind in which the amount is at
 * least 1, or the smallest when it is under 1 of all of them.
 *
 * @param base - The amount in the base unit (g or ml).
 * @param kind - Mass or volume.
 * @param system - The household's units.
 * @returns The unit and the amount in it.
 */
export function bestUnit(
  base: number,
  kind: "mass" | "volume",
  system: UnitSystem,
): { readonly qty: number; readonly unit: UnitCode } {
  const shown = SHOWN[kind][system];
  let chosen = shown[0];
  for (const unit of shown) {
    // A hair under 1 still counts as 1: the published constants are rounded, so 3 tsp is 0.99997 tbsp.
    if (base / UNITS[unit].factor >= 1 - 1e-4) chosen = unit;
  }
  return { qty: base / UNITS[chosen].factor, unit: chosen };
}

/**
 * Scales a quantity, or a range, by a factor, as when a recipe for 4 is cooked for 6.
 *
 * @param qty - The quantity, or null for none.
 * @param qtyMax - The top of a range, or null.
 * @param factor - Such as 1.5.
 * @returns Both, scaled; nulls stay null.
 */
export function scaleQuantity(
  qty: number | null,
  qtyMax: number | null,
  factor: number,
): { readonly qty: number | null; readonly qtyMax: number | null } {
  return {
    qty: qty === null ? null : qty * factor,
    qtyMax: qtyMax === null ? null : qtyMax * factor,
  };
}

/** The fractions a cook reads, with their glyphs. */
const FRACTIONS: readonly (readonly [number, string])[] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];

/** How close a decimal must be to a fraction to be shown as one: 0.33 is ⅓, 0.3 is not. */
const FRACTION_TOLERANCE = 0.02;

/**
 * One number, as a fraction when asked and when it is close to one, otherwise with at most two decimals.
 *
 * @param value - The number.
 * @param fractions - Whether fractions may be used.
 * @param locale - For the decimal separator.
 * @returns The text.
 */
function formatNumber(value: number, fractions: boolean, locale: string): string {
  if (fractions) {
    const whole = Math.floor(value + FRACTION_TOLERANCE);
    const rest = value - whole;
    if (Math.abs(rest) <= FRACTION_TOLERANCE) return String(whole);
    const glyph = FRACTIONS.find(([fraction]) => Math.abs(rest - fraction) <= FRACTION_TOLERANCE);
    if (glyph !== undefined) return whole === 0 ? glyph[1] : `${String(whole)}${glyph[1]}`;
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

/**
 * The number part of a quantity, as a list or recipe shows it: fractions for US units, count units, and bare counts
 * (½ cup, 1½ cans, ⅓); decimals in the locale's style for metric units (1.5 kg); a range with an en dash (2–3).
 *
 * @param qty - The quantity; null shows nothing.
 * @param qtyMax - The top of a range, or null.
 * @param unit - Its unit, or null for a bare count.
 * @param locale - For the decimal separator, such as `en-GB`.
 * @returns The text, or an empty string without a quantity.
 */
export function formatQuantity(
  qty: number | null,
  qtyMax: number | null,
  unit: UnitCode | null,
  locale: string,
): string {
  if (qty === null) return "";
  const info = unit === null ? count : UNITS[unit];
  const fractions = info.system !== "metric";
  const low = formatNumber(qty, fractions, locale);
  if (qtyMax === null || qtyMax <= qty) return low;
  return `${low}–${formatNumber(qtyMax, fractions, locale)}`;
}

/**
 * The count a unit's name agrees with: the larger end of a range ("1–2 cloves"), and one for anything up to one, so a
 * fraction reads as one ("½ cup"), as cooks write it, though English plural rules would say "0.5 cups".
 *
 * @param qty - The quantity, or null for none.
 * @param qtyMax - The top of its range, or null.
 * @returns The count to choose the unit's plural by.
 */
export function unitCount(qty: number | null, qtyMax: number | null): number {
  const top = qtyMax ?? qty ?? 1;
  return top <= 1 ? 1 : top;
}

/**
 * An amount and its unit's name as one piece on screen: joined by a no-break space, so "4 cloves" never wraps apart.
 *
 * @param amount - The formatted quantity, from `formatQuantity`; empty for a unit alone.
 * @param unitName - The unit's name in the reader's language, or null for a bare count.
 * @returns The text, or an empty string with neither.
 */
export function amountText(amount: string, unitName: string | null): string {
  if (unitName === null) return amount;
  return amount === "" ? unitName : `${amount}\u00a0${unitName}`;
}
