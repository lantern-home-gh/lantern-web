// money.ts: the budget's money as text: minor units (bigint) formatted in the household's currency and locale, and
// typed amounts read back into minor units.

// Formatting goes through Intl.NumberFormat with the amount as a decimal string, which Intl formats exactly, so no
// amount passes through a floating-point number on its way to the screen (BUD-2).

import { evaluateArithmetic, type ArithmeticFailure } from "./arithmetic";

/** What formatting and reading money need: the household's currency and locale. */
export interface MoneyLocale {
  /** An ISO 4217 code, such as `EUR`. */
  readonly currency: string;
  /** A BCP 47 tag, such as `de-DE`. */
  readonly locale: string;
}

/** A typed amount read: its minor units and the arithmetic to keep, or why it didn't read. */
export type AmountRead =
  | {
      readonly ok: true;
      readonly minor: bigint;
      /** The text as typed when it used arithmetic, kept so the field shows it again; null for a plain number. */
      readonly expression: string | null;
    }
  | { readonly ok: false; readonly failure: ArithmeticFailure };

/** Options for {@link formatMoney}. */
export interface MoneyFormatOptions {
  /** `exceptZero` for a difference shown as +12.00 or −3.50; `auto` (the default) signs only what's negative. */
  readonly signDisplay?: "auto" | "exceptZero";
  /** Whole units only, for a chart's axis or a tight cell: "€1,235". */
  readonly whole?: boolean;
}

/**
 * How many minor digits a currency has: 2 for the euro and the dollar, 0 for the yen, 3 for the Bahraini dinar.
 *
 * @param currency - An ISO 4217 code.
 * @returns Intl's fraction digits for it.
 */
export function minorDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/**
 * An amount as the household writes money: "£1,234.50", "1.234,50 €", "¥1,235".
 *
 * @param minor - The amount in minor units.
 * @param money - The household's currency and locale.
 * @param options - The sign to show, and whether to show whole units only (rounded half away from zero).
 * @returns The text.
 */
export function formatMoney(
  minor: bigint,
  money: MoneyLocale,
  options: MoneyFormatOptions = {},
): string {
  const digits = minorDigits(money.currency);
  const format = new Intl.NumberFormat(money.locale, {
    style: "currency",
    currency: money.currency,
    signDisplay: options.signDisplay ?? "auto",
    // Intl rounds half away from zero by default, as money is rounded.
    ...(options.whole === true ? { maximumFractionDigits: 0 } : {}),
  });
  return format.format(decimalString(minor, digits));
}

/**
 * An amount as an amount field shows it for editing: the locale's decimal mark, no currency, no grouping ("1234,50").
 *
 * @param minor - The amount in minor units.
 * @param money - The household's currency and locale.
 * @returns The text, which {@link readAmount} reads back to the same amount.
 */
export function amountFieldText(minor: bigint, money: MoneyLocale): string {
  const digits = minorDigits(money.currency);
  return new Intl.NumberFormat(money.locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(decimalString(minor, digits));
}

/**
 * Reads what was typed in an amount field: a number in the household's locale ("1,234.50", "1.234,50", "-42"), or
 * arithmetic on numbers ("12.93+100/12"), as BUD-2's fields take.
 *
 * @param text - What was typed.
 * @param money - The household's currency and locale.
 * @returns The amount in minor units, rounded half away from zero, and the expression to keep; or why it didn't read
 *   (`empty`, `invalid`, `divide_by_zero`, `too_large`).
 */
export function readAmount(text: string, money: MoneyLocale): AmountRead {
  const result = evaluateArithmetic(text, {
    group: groupSeparator(money.locale),
    digits: minorDigits(money.currency),
  });
  if (!result.ok) return result;
  return { ok: true, minor: result.minor, expression: result.arithmetic ? text.trim() : null };
}

/**
 * The locale's group separator: "," in English, "." in German, a narrow space in French, "’" in Swiss German.
 *
 * @param locale - A BCP 47 tag.
 * @returns The separator, or "," when the locale groups with none.
 */
function groupSeparator(locale: string): string {
  return (
    new Intl.NumberFormat(locale).formatToParts(1_234_567).find((part) => part.type === "group")
      ?.value ?? ","
  );
}

/**
 * An amount in minor units as an exact decimal string Intl formats without rounding it through a number.
 *
 * @param minor - The amount in minor units.
 * @param digits - The currency's minor digits.
 * @returns The decimal, such as `-1234.50`.
 */
function decimalString(minor: bigint, digits: number): `${number}` {
  const negative = minor < 0n;
  const padded = (negative ? -minor : minor).toString().padStart(digits + 1, "0");
  const whole = padded.slice(0, padded.length - digits);
  const fraction = digits > 0 ? `.${padded.slice(padded.length - digits)}` : "";
  return `${negative ? "-" : ""}${whole}${fraction}` as `${number}`;
}
