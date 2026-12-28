// route.ts: POST /api/v1/meal-plan/to-grocery: adds a recipe's, a day's, or a week's ingredients to a grocery list,
// merging into the items already there.

import { addMealsToGrocery, getDb } from "@app/core";
import { toGrocerySchema, type ToGrocery, type ToGroceryResult } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers `{ listId, added, merged, itemIds }`. For whoever may add list items: a child too, and a display with lists
 * on (403 for the contributor and a display with lists off); 400 for a bad body; 422 `unknown_recipe`,
 * `unknown_list`, or `no_grocery_list`.
 */
export const POST = defineRoute<ToGrocery>({
  method: "POST",
  auth: "required",
  body: toGrocerySchema,
  handler: ({ principal, body }): Promise<ToGroceryResult> =>
    addMealsToGrocery(getDb(), principal, body),
});
