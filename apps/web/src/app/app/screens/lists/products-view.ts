// products-view.ts: what the Products page shows.

// The household's products matching a search, grouped by category in a shop's order, the other names that find each,
// which product a new name would land on, and when each was last bought and used.

import {
  AISLES,
  normalizeName,
  productKey,
  type Aisle,
  type Product,
  type Temporal,
} from "@app/shared";
import { madeAgo } from "@/components/meals/made-ago";

/** One category's products, by name. */
export interface ProductGroup {
  readonly category: Aisle;
  readonly products: readonly Product[];
}

/**
 * The products matching a search, grouped by category in the aisles' order, each group by name. A product with no
 * category is under Other, as the board files it. A product matches when its name, or a name that finds it, contains
 * the search, compared as names are (case, accents, and plurals don't matter).
 *
 * @param products - The household's products.
 * @param search - What is typed in the search field.
 * @param locale - The household's locale, for sorting names.
 * @returns The groups that have any, in order.
 */
export function productGroups(
  products: readonly Product[],
  search: string,
  locale: string,
): ProductGroup[] {
  const query = normalizeName(search);
  const matching = products.filter(
    (product) =>
      query === "" ||
      normalizeName(product.name).includes(query) ||
      product.keys.some((key) => key.includes(query)),
  );
  return AISLES.flatMap((category) => {
    const group = matching
      .filter((product) => (product.category ?? "other") === category)
      .sort((a, b) => a.name.localeCompare(b.name, locale));
    return group.length === 0 ? [] : [{ category, products: group }];
  });
}

/**
 * The other names that find a product: its keys but its own name's, which are what it was called before or what was
 * merged into it.
 *
 * @param product - The product.
 * @returns The names, as keys.
 */
export function otherNames(product: Product): string[] {
  const own = productKey(product.name);
  return product.keys.filter((key) => key !== own);
}

/**
 * The other product a name already finds. Renaming onto it is refused (409 `product_exists`), so the page offers a
 * merge instead.
 *
 * @param products - The household's products.
 * @param name - The new name.
 * @param except - The product being renamed, whose own names are fine.
 * @returns The product holding the name, if another one does.
 */
export function holderOf(
  products: readonly Product[],
  name: string,
  except: string,
): Product | undefined {
  const key = productKey(name);
  if (key === "") return undefined;
  return products.find((product) => product.id !== except && product.keys.includes(key));
}

/** The words around a product's dates, from the caller's messages. */
export interface DatesWords {
  readonly bought: (when: string) => string;
  readonly neverBought: string;
  readonly used: (when: string) => string;
  readonly neverUsed: string;
}

/**
 * When a product was last bought and last used, in a line ("Bought yesterday · Used 3 days ago"). A purchase is an
 * instant, read as a day on the household's clock, so one made late at night isn't a day early.
 *
 * @param product - The product's dates.
 * @param today - The household's today.
 * @param timeZone - The household's time zone.
 * @param locale - The household's locale, for the relative words.
 * @param words - The words around them.
 * @returns The line.
 */
export function productDates(
  product: Pick<Product, "lastBoughtAt" | "lastUsedOn">,
  today: Temporal.PlainDate,
  timeZone: string,
  locale: string,
  words: DatesWords,
): string {
  const bought =
    product.lastBoughtAt === null
      ? words.neverBought
      : words.bought(
          madeAgo(product.lastBoughtAt.toZonedDateTimeISO(timeZone).toPlainDate(), today, locale),
        );
  const used =
    product.lastUsedOn === null
      ? words.neverUsed
      : words.used(madeAgo(product.lastUsedOn, today, locale));
  return `${bought} · ${used}`;
}
