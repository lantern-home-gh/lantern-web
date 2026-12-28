// currency.ts: the budget's one currency per household: its ISO 4217 code on the wire, and the default a household's
// locale gives it.

// Intl formats a currency but can't say which one a region uses, so the lists below give each region's own (ISO 3166
// to ISO 4217, as of 2026: Croatia and Bulgaria on the euro). A locale without a region takes its likely one through
// Intl.Locale's maximize(), so "en" is the United States and "de" Germany.

import * as z from "zod";

/** Where nothing else says: a region the table lacks, or a code this runtime's Intl doesn't know. */
const FALLBACK_CURRENCY = "USD";

// Currencies used by several regions: a currency, then its regions.
const SHARED_CURRENCIES = [
  "EUR AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT",
  "USD AS BQ EC FM GU IO MH MP PA PR PW SV TC TL UM US VG VI ZW",
  "XOF BF BJ CI GW ML NE SN TG",
  "XAF CF CG CM GA GQ TD",
  "XCD AG AI DM GD KN LC MS VC",
  "XPF NC PF WF",
  "AUD AU CC CX HM KI NF NR TV",
  "NZD CK NU NZ PN TK",
  "GBP GB GG IM JE",
  "CHF CH LI",
  "DKK DK FO GL",
  "NOK BV NO SJ",
  "ILS IL PS",
  "MAD EH MA",
  "ANG CW SX",
] as const;

// Currencies used by one region each, named for it: an ISO 4217 code's first two letters are its region's code.
const OWN_CURRENCIES = [
  "AED AFN ALL AMD AOA ARS AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF",
  "CLP CNY COP CRC CUP CVE CZK DJF DOP DZD EGP ERN ETB FJD FKP GEL GHS GIP GMD GNF GTQ GYD HKD HNL",
  "HTG HUF IDR INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL",
  "LYD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NPR OMR PEN PGK PHP PKR PLN",
  "PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND",
  "TOP TRY TTD TWD TZS UAH UGX UYU UZS VES VND VUV WST YER ZAR ZMW",
].join(" ");

/** Region to currency, built once from the two lists. */
const CURRENCY_BY_REGION: ReadonlyMap<string, string> = new Map([
  ...OWN_CURRENCIES.split(" ").map((code) => [code.slice(0, 2), code] as const),
  ...SHARED_CURRENCIES.flatMap((line) => {
    const [currency = FALLBACK_CURRENCY, ...regions] = line.split(" ");
    return regions.map((region) => [region, currency] as const);
  }),
]);

/**
 * Whether a code names a currency this runtime's Intl knows, such as `EUR` or `JPY`.
 *
 * @param code - The candidate.
 * @returns True for an upper-case ISO 4217 code that `Intl.supportedValuesOf("currency")` lists.
 */
export function isCurrencyCode(code: string): boolean {
  return /^[A-Z]{3}$/.test(code) && Intl.supportedValuesOf("currency").includes(code);
}

/** An ISO 4217 currency code, as the household's budget currency. */
export const currencyCodeSchema = z
  .string()
  .length(3)
  .refine(isCurrencyCode, { message: "Not a known currency" });

/**
 * The currency a household's locale suggests: its region's, or its likely region's when it names none.
 *
 * @param locale - A BCP 47 tag, such as `en-GB`, `pt-BR`, or `de`.
 * @returns An ISO 4217 code: `GBP`, `BRL`, `EUR`; `USD` for a region the table lacks or a tag Intl can't read.
 */
export function currencyForLocale(locale: string): string {
  let region: string | undefined;
  try {
    region = new Intl.Locale(locale).maximize().region;
  } catch {
    return FALLBACK_CURRENCY;
  }
  const currency = region === undefined ? undefined : CURRENCY_BY_REGION.get(region);
  return currency !== undefined && isCurrencyCode(currency) ? currency : FALLBACK_CURRENCY;
}
