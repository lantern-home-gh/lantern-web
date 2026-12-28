// merge.ts: the rules for merging ingredient lines: lines of the same product (or name) in units that add together
// become one, in a recipe and on the grocery list.

// Lines going onto the grocery list add to the unchecked items already there instead of repeating them
// (docs/decisions/221-ingredient-lines.md, 429-recipe-products.md). Pure: #247 applies the plan, #254 previews it.

import { normalizeName } from "./normalize";
import { productKey } from "./product-key";
import { UNITS, bestUnit, compatible, convert, type UnitCode, type UnitSystem } from "./units";

/** A line to merge: what to buy, how much, and whatever the caller needs to trace it back (such as a recipe id). */
export interface MergeLine<Ref> {
  readonly name: string;
  readonly qty: number | null;
  readonly unit: UnitCode | null;
  readonly refs: readonly Ref[];
  /** The product it names (LST-10), when known: lines of one product are one thing, whatever they call it. */
  readonly productId?: string | null;
}

/**
 * The partition lines of one name fall into: mass, volume, each count unit on its own, and bare counts.
 *
 * @param unit - A line's unit.
 * @returns The partition's key.
 */
function partition(unit: UnitCode | null): string {
  if (unit === null) return "none";
  const { kind } = UNITS[unit];
  return kind === "count" ? `count:${unit}` : kind;
}

/** Lines of one name and partition: never empty. */
type Group<Ref> = [MergeLine<Ref>, ...MergeLine<Ref>[]];

/**
 * Adds up lines that all fall in one partition. A unit every line shares is kept; mixed units of mass or volume are
 * summed in the base unit and shown in {@link bestUnit}'s. Lines without a quantity count only when no line has one.
 *
 * @param lines - Lines of one product or name and partition, in order.
 * @param system - The household's units.
 * @returns One line, named (and carrying whatever else the caller put on it) after the first.
 */
function sum<Ref>(lines: Readonly<Group<Ref>>, system: UnitSystem): MergeLine<Ref> {
  const [first] = lines;
  const refs = [...new Set(lines.flatMap((line) => line.refs))];
  const measured = lines.filter((line) => line.qty !== null);
  const units = new Set(measured.map((line) => line.unit));
  const [unit] = units;
  if (measured.length === 0) return { ...first, qty: null, refs };
  if (units.size === 1) {
    const total = measured.reduce((acc, line) => acc + (line.qty ?? 0), 0);
    return { ...first, qty: total, unit: unit ?? null, refs };
  }
  // Mixed units within one partition are all mass or all volume.
  let base = 0;
  let kind: "mass" | "volume" = "mass";
  for (const line of measured) {
    if (line.unit === null) continue;
    const info = UNITS[line.unit];
    base += (line.qty ?? 0) * info.factor;
    if (info.kind !== "count") kind = info.kind;
  }
  const best = bestUnit(base, kind, system);
  return { ...first, qty: best.qty, unit: best.unit, refs };
}

/**
 * Merges lines that name the same thing in units that add together: "2 cups milk" and "250 ml milk" become one line,
 * "1 cup flour" and "200 g flour" stay two, and "eggs" and "egg" are one. The same thing is the same product (LST-10),
 * so "scallions" and "spring onions" are one once merged into one product; a line without one goes by its name (by
 * {@link normalizeName}).
 *
 * @param lines - The lines, in order; the first of each thing gives the merged line its name.
 * @param options - The household's units.
 * @param options.system - Metric or imperial, for a total in mixed units.
 * @returns The merged lines, in the order each first appeared.
 */
export function mergeIngredients<Ref>(
  lines: readonly MergeLine<Ref>[],
  options: { readonly system: UnitSystem },
): MergeLine<Ref>[] {
  const groups = new Map<string, Group<Ref>>();
  for (const line of lines) {
    const key = normalizeName(line.name);
    if (key === "") continue;
    const thing = line.productId == null ? `name:${key}` : `product:${line.productId}`;
    const group = `${thing}\u0000${partition(line.unit)}`;
    const current = groups.get(group);
    if (current === undefined) groups.set(group, [line]);
    else current.push(line);
  }
  return [...groups.values()].map((group) => sum(group, options.system));
}

/** An unchecked item already on the list, as {@link planMerge} reads it. */
export interface ExistingItem {
  readonly id: string;
  readonly text: string;
  readonly quantity: number | null;
  readonly unit: UnitCode | null;
  /** Its product (LST-10), if it has one. */
  readonly productId?: string | null;
  /** The name it shows, its product's (LST-10), for a preview's words; its text by default. */
  readonly name?: string;
}

/** What adding lines to a list does: items whose quantity grows, and new items. */
export interface MergePlan<Ref> {
  readonly updates: readonly {
    readonly id: string;
    readonly quantity: number | null;
    readonly unit: UnitCode | null;
    readonly refs: readonly Ref[];
  }[];
  readonly inserts: readonly MergeLine<Ref>[];
}

/**
 * Plans adding lines to a list: the lines are merged with each other first, then each adds to the first unchecked
 * item of the same thing in a unit it adds to, kept in the item's unit; the rest are new items. The same thing is the
 * same product when the line and the item both name one, and otherwise the same name. An item without a quantity
 * takes the line's only if its unit matches too ("milk" and "milk" stay one item).
 *
 * @param existing - The list's unchecked items.
 * @param incoming - The lines to add, such as a recipe's ingredients.
 * @param options - The household's units.
 * @param options.system - Metric or imperial.
 * @returns The updates and inserts.
 */
export function planMerge<Ref>(
  existing: readonly ExistingItem[],
  incoming: readonly MergeLine<Ref>[],
  options: { readonly system: UnitSystem },
): MergePlan<Ref> {
  const updates: MergePlan<Ref>["updates"][number][] = [];
  const inserts: MergeLine<Ref>[] = [];
  const used = new Set<string>();
  for (const line of mergeIngredients(incoming, options)) {
    const key = normalizeName(line.name);
    const item = existing.find(
      (candidate) =>
        !used.has(candidate.id) &&
        (line.productId != null && candidate.productId != null
          ? candidate.productId === line.productId
          : // The item's text is read as a line is, so quick add's "eggs, large" is a recipe's eggs.
            productKey(candidate.text) === key) &&
        partition(candidate.unit) === partition(line.unit) &&
        (candidate.unit === null || line.unit === null || compatible(candidate.unit, line.unit)),
    );
    if (item === undefined) {
      inserts.push(line);
      continue;
    }
    used.add(item.id);
    const added =
      line.qty === null
        ? null
        : item.unit === null || line.unit === null
          ? line.qty
          : convert(line.qty, line.unit, item.unit);
    updates.push({
      id: item.id,
      quantity: added === null ? item.quantity : (item.quantity ?? 0) + added,
      unit: item.unit ?? line.unit,
      refs: line.refs,
    });
  }
  return { updates, inserts };
}
