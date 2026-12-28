// ideas.ts: AI meal ideas: a handful of meals suggested by the household's AI provider, from its recipe box and its
// stated preferences, for the meal editor to plan as free text.

// Only while AI is on (requireLlmClient), and only on a member's request: the provider is sent the household's
// preferences and its recipe box's titles and tags, which Settings → AI says plainly. Each person may ask ten times an
// hour, as a provider that charges by the token would want.

import { mealIdeasResponseSchema, nowInstant, type MealIdeasResponse } from "@app/shared";
import { requireLlmClient, type AiDependencies } from "../ai/provider";
import { householdDate } from "../chores/schedule";
import type { Db } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, UnavailableError } from "../errors";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** Ten requests for ideas an hour per person. */
export const ideasLimiter = new AttemptLimiter(10, 3600);

/** The recipes the provider is told about, at most: the box's titles and tags, not its recipes. */
const BOX_LIMIT = 200;

/** What asking for ideas depends on; tests replace them. */
export interface IdeasDependencies extends AiDependencies {
  readonly limiter?: AttemptLimiter;
}

/**
 * The instructions for ideas: what the household likes, what its box holds, and today.
 *
 * @param input - The preferences, the box, and today.
 * @param input.preferences - The household's preferences in its own words; empty for none.
 * @param input.box - The box's recipes, by title and tags.
 * @param input.today - Today on the household's clock, for the season.
 * @returns The system prompt.
 */
export function ideasPrompt(input: {
  readonly preferences: string;
  readonly box: readonly { readonly title: string; readonly tags: readonly string[] }[];
  readonly today: string;
}): string {
  const box = input.box.map((recipe) =>
    recipe.tags.length === 0 ? recipe.title : `${recipe.title} (${recipe.tags.join(", ")})`,
  );
  return [
    "You suggest meals for a family to plan. Suggest up to five varied meals for the coming week: some they already",
    "make, named exactly as in their recipe box, and some new ones they might like. For each, give its name and a",
    "short note on why it fits. Follow their preferences.",
    `Today is ${input.today}.`,
    `Their preferences: ${input.preferences === "" ? "none given" : input.preferences}`,
    `Their recipe box: ${box.length === 0 ? "empty" : box.join("; ")}`,
  ].join("\n");
}

/**
 * Asks the provider for meal ideas (MEAL-7, AI-5). An answer out of shape is asked for again once, as AI-3 says.
 *
 * Network calls: one or two completions to the provider.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`activities.write`), who plan meals.
 * @param deps - The provider's dependencies and the limiter.
 * @returns Up to five ideas.
 * @throws ForbiddenError for anyone else; ConflictError `ai_off` with the provider at None, or `too_many_ideas` past
 *   ten an hour; UnavailableError with the provider's code when it fails.
 */
export async function suggestMealIdeas(
  db: Db,
  principal: Principal,
  deps: IdeasDependencies = {},
): Promise<MealIdeasResponse> {
  authorize(principal, "activities.write");
  const client = await requireLlmClient(db, deps);
  const key = principal.kind === "user" ? `user:${principal.userId}` : `other:${principal.kind}`;
  if (!(deps.limiter ?? ideasLimiter).allow(key, nowInstant())) {
    throw new ConflictError(
      "That's a lot of ideas for one hour. Try again later.",
      "too_many_ideas",
    );
  }
  const [settings, household, recipes] = await Promise.all([
    getHouseholdSettings(db),
    db.household.findFirst({ select: { timezone: true } }),
    db.recipe.findMany({
      where: { deletedAt: null },
      select: { title: true, tags: true },
      orderBy: [{ favorite: "desc" }, { title: "asc" }],
      take: BOX_LIMIT,
    }),
  ]);
  const request = {
    system: ideasPrompt({
      preferences: settings.mealPreferences,
      box: recipes,
      today: householdDate(nowInstant(), household?.timezone ?? "UTC").toString(),
    }),
    text: "What should we eat this week?",
    schema: mealIdeasResponseSchema,
    name: "meal_ideas",
  };
  try {
    return await client.complete(request);
  } catch (error) {
    if (!(error instanceof UnavailableError && error.code === "ai_bad_response")) throw error;
    return client.complete(request);
  }
}
