// aisles.ts: the aisle a new product starts in: a starter map of common items built into the shared package, so an item
// added offline lands under the aisle the server will give it (docs/decisions/446-keywords-server.md).

import type { Aisle } from "../api/lists";
import { parseCountedIngredientLine } from "../recipes/ingredients";
import { normalizeName } from "../recipes/normalize";

/**
 * Common grocery items by aisle, in English, comma-separated. Phrases beat single words ("peanut butter" isn't
 * dairy); each is matched by its comparison key, so singular or plural doesn't matter.
 */
const STARTER: Readonly<Record<Aisle, string>> = {
  produce: `
    apple, banana, orange, lemon, lime, grapefruit, pear, peach, plum, nectarine, apricot, cherry, grape, strawberry,
    blueberry, raspberry, blackberry, cranberry, melon, watermelon, cantaloupe, pineapple, mango, papaya, kiwi,
    avocado, tomato, cherry tomato, potato, sweet potato, onion, red onion, spring onion, scallion, shallot, garlic,
    ginger, carrot, celery, cucumber, zucchini, courgette, eggplant, aubergine, pepper, bell pepper, chili, chilli,
    jalapeno, lettuce, romaine, spinach, kale, arugula, rocket, cabbage, broccoli, cauliflower, brussels sprout,
    asparagus, green bean, pea, snap pea, corn, mushroom, leek, beet, beetroot, radish, turnip, parsnip, squash,
    butternut squash, pumpkin, basil, parsley, cilantro, coriander, mint, dill, rosemary, thyme, sage, chive, salad,
    bean sprout, fennel, artichoke, okra, rhubarb, fig
  `,
  bakery: `
    bread, sourdough, baguette, bagel, roll, bun, croissant, muffin, english muffin, tortilla, pita, naan, wrap,
    brioche, loaf, cake, doughnut, donut, crumpet
  `,
  dairy_eggs: `
    milk, egg, butter, cheese, cheddar, mozzarella, parmesan, feta, brie, goat cheese, cream cheese, cottage cheese,
    ricotta, yogurt, yoghurt, greek yogurt, cream, heavy cream, double cream, single cream, sour cream, creme fraiche,
    half and half, buttermilk, margarine, oat milk, almond milk, soy milk, kefir, ghee
  `,
  meat_seafood: `
    chicken, chicken breast, chicken thigh, turkey, beef, ground beef, minced beef, mince, steak, pork, pork chop,
    bacon, sausage, lamb, veal, duck, salmon, tuna steak, cod, haddock, tilapia, shrimp, prawn, scallop, mussel, crab,
    lobster, fish, fillet
  `,
  deli: `
    ham, salami, prosciutto, pepperoni, chorizo, sliced turkey, hummus, olive, deli meat, pastrami, roast beef,
    coleslaw, pate
  `,
  frozen: `
    frozen pea, frozen vegetable, frozen fruit, frozen berry, frozen pizza, ice cream, ice, fish finger, fish stick,
    frozen chip, frozen fry, sorbet, ice lolly, popsicle, frozen corn, frozen spinach
  `,
  pantry: `
    pasta, spaghetti, penne, macaroni, noodle, rice, quinoa, couscous, lentil, oat, oil, olive oil, vegetable oil,
    vinegar, soy sauce, ketchup, mustard, mayonnaise, mayo, hot sauce, salsa, pesto, peanut butter, jam, honey,
    maple syrup, stock, broth, chicken stock, beef stock, vegetable stock, chicken broth, beef broth, vegetable broth,
    stock cube, bouillon, nut, almond, walnut, cashew, peanut, raisin, dried fruit, tahini,
    curry paste, breadcrumb, polenta, bulgur, barley
  `,
  canned: `
    canned tomato, chopped tomato, diced tomato, tomato paste, tomato puree, passata, baked bean, kidney bean,
    black bean, chickpea, canned corn, tuna, sardine, anchovy, coconut milk, soup, canned fruit, refried bean,
    cannellini bean, butter bean
  `,
  baking_spices: `
    flour, all purpose flour, sugar, brown sugar, icing sugar, powdered sugar, baking powder, baking soda,
    bicarbonate of soda, yeast, vanilla, vanilla extract, cocoa, chocolate chip, salt, black pepper,
    cinnamon, nutmeg, paprika, cumin, oregano, chili powder, curry powder, turmeric, garlic powder, onion powder,
    bay leaf, cornstarch, cornflour, sprinkle, food coloring, gelatin
  `,
  breakfast: `
    cereal, granola, muesli, porridge, oatmeal, pancake mix, waffle, cornflake
  `,
  snacks: `
    chip, crisp, potato chip, tortilla chip, pretzel, popcorn, cracker, cookie, biscuit, chocolate, candy, sweet,
    gummy, granola bar, cereal bar, trail mix, rice cake
  `,
  beverages: `
    water, sparkling water, juice, orange juice, apple juice, soda, cola, lemonade, coffee, tea, beer, wine, red wine,
    white wine, kombucha, tonic, energy drink, coconut water
  `,
  household: `
    dish soap, washing up liquid, dishwasher tablet, detergent, laundry detergent, fabric softener, paper towel,
    kitchen roll, toilet paper, toilet roll, tissue, trash bag, bin bag, garbage bag, aluminium foil, aluminum foil,
    foil, cling film, plastic wrap, sponge, bleach, cleaner, battery, light bulb, napkin, sandwich bag
  `,
  personal_care: `
    shampoo, conditioner, soap, body wash, toothpaste, toothbrush, deodorant, razor, shaving cream, lotion, sunscreen,
    floss, mouthwash, cotton bud, cotton pad, tampon, sanitary pad, hand soap, lip balm, painkiller, vitamin, plaster,
    bandage
  `,
  baby: `
    diaper, nappy, baby wipe, wipe, formula, baby food, baby formula
  `,
  pets: `
    dog food, cat food, cat litter, litter, pet food, dog treat, cat treat, bird seed, fish food
  `,
  other: "",
};

/** Every starter phrase's comparison key ({@link normalizeName}) with its aisle, as listed. */
export const STARTER_PHRASES: readonly (readonly [string, Aisle])[] = (
  Object.entries(STARTER) as [Aisle, string][]
).flatMap(([aisle, phrases]) =>
  phrases
    .split(",")
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase !== "")
    .map((phrase) => [normalizeName(phrase), aisle] as const),
);

/** The starter map, by comparison key. A phrase listed twice would let one aisle shadow another; a test forbids it. */
export const STARTER_AISLES: ReadonlyMap<string, Aisle> = new Map(STARTER_PHRASES);

/** The longest phrase the starter map holds, in words: no window of a name longer than this can match. */
const LONGEST = Math.max(...[...STARTER_AISLES.keys()].map((key) => key.split(" ").length));

/**
 * The phrases of a name that a keyword could match, longest first and, among equal lengths, the one ending last
 * first: in English the head noun comes last, so "chicken stock" is stock before it is chicken.
 *
 * @param name - The item's name, without its quantity.
 * @param longest - The most words a keyword has.
 * @returns Each window's comparison key.
 */
function windows(name: string, longest: number): string[] {
  const words = normalizeName(name)
    .split(" ")
    .filter((word) => word !== "");
  const keys: string[] = [];
  for (let length = Math.min(longest, words.length); length >= 1; length -= 1) {
    for (let start = words.length - length; start >= 0; start -= 1) {
      // Each window is normalised on its own, so a plural inside a longer name ("eggs and bacon") still matches.
      keys.push(normalizeName(words.slice(start, start + length).join(" ")));
    }
  }
  return keys;
}

/** No keywords: the starter map alone, which is how every new product starts now (LST-2). */
const NO_KEYWORDS: ReadonlyMap<string, Aisle | null> = new Map();

/**
 * The aisle a new product starts in: an item in a can or jar is canned, whatever its size ("1 (28 ounce) can"), then
 * the longest phrase the starter map knows. Keywords given win first (one set to null means "no aisle"); only the
 * products backfill passes any, an older household's own, retired since (#446).
 *
 * @param text - The item as typed, such as "2 cans chopped tomatoes"; its quantity and unit are read and set aside.
 * @param overrides - Keywords by comparison key, null for "no aisle"; none by default.
 * @returns The aisle, or null when nothing matches.
 */
export function categorize(
  text: string,
  overrides: ReadonlyMap<string, Aisle | null> = NO_KEYWORDS,
): Aisle | null {
  // Counted, since reading a sized can's amount would leave it in ounces, not a can.
  const line = parseCountedIngredientLine(text);
  const longestOverride = Math.max(1, ...[...overrides.keys()].map((key) => key.split(" ").length));
  for (const key of windows(line.name, longestOverride)) {
    if (overrides.has(key)) return overrides.get(key) ?? null;
  }
  if (line.unit === "can" || line.unit === "jar") return "canned";
  for (const key of windows(line.name, LONGEST)) {
    const aisle = STARTER_AISLES.get(key);
    if (aisle !== undefined) return aisle;
  }
  return null;
}
