// recipe-text.ts: reading a recipe out of a video's caption with the AI provider, when the caption rules can't: the
// prompt, the answer's schema, and the checks that keep the model to the caption's own words.

// The model is sent the caption alone, nothing about the household (docs/decisions/1012-caption-ai.md). Its answer
// is checked as AI-3's are: an answer out of shape, or with something the caption doesn't say, is asked for again
// once, naming what was wrong, then fails. The recipe is saved straight away and opened in the editor to check.

import { nameWords, singular } from "@app/shared";
import * as z from "zod";
import { UnavailableError } from "../errors";
import type { LlmClient } from "../integrations/llm/client";
import { LIMITS, type ExtractedStep } from "../recipes/extract/normalize";

/** What the model answers: a recipe in the caption's own words, or `found: false`. */
const answerSchema = z.object({
  found: z.boolean().describe("false when the caption holds no recipe"),
  title: z.string().nullable(),
  servings: z.number().int().nullable(),
  prepMinutes: z.number().int().nullable(),
  cookMinutes: z.number().int().nullable(),
  ingredients: z.array(
    z.object({
      section: z.string().nullable().describe('such as "For the sauce"; null for none'),
      lines: z.array(z.string()).describe('each as the caption writes it, such as "2 cups flour"'),
    }),
  ),
  steps: z.array(
    z.object({
      section: z.string().nullable(),
      steps: z.array(z.string()),
    }),
  ),
});

type Answer = z.infer<typeof answerSchema>;

/** A recipe read from a caption, in the recipe box's terms. */
export interface CaptionRecipe {
  readonly title: string;
  readonly servings: number | null;
  readonly prepMinutes: number | null;
  readonly cookMinutes: number | null;
  /** A section is a line ending in a colon before its own, as the recipe box reads them. */
  readonly ingredientLines: readonly string[];
  readonly steps: readonly ExtractedStep[];
}

/** The longest a time may be: two days, which a slow-proved bread can need. */
const MAX_MINUTES = 2880;

/**
 * The instructions, which name nothing but the task: the caption follows as the text.
 *
 * @returns The system prompt.
 */
export function recipeTextPrompt(): string {
  return [
    "You read a recipe out of a social media video's caption. The caption follows.",
    "- Copy the ingredients and steps in the caption's own words and amounts, in its language. Translate nothing.",
    "- Invent nothing: no ingredient, amount, step, time, or serving count the caption doesn't give. Leave out what",
    "  it doesn't say (null), and skip hashtags, links, and chatter.",
    "- Group ingredients and steps under the caption's own section names, or one group with a null section.",
    "- The title is the dish's name, as the caption gives it or in a few plain words.",
    "- When the caption holds no recipe, answer found: false with empty lists.",
  ].join("\n");
}

/**
 * The words two texts are compared by: lowercase, without accents, singular, three letters or more, digits taken as
 * spaces, so "a", "of", and amounts ("200g") don't count but "3eggs" keeps its eggs.
 *
 * @param text - A caption or a line.
 * @returns Its words.
 */
function wordsOf(text: string): Set<string> {
  return new Set(
    nameWords(text.replace(/\d+/g, " "))
      .map(singular)
      .filter((word) => word.length >= 3),
  );
}

/** Runs of Chinese, Japanese, or Korean script, which are written without spaces between words. */
const CJK_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;

/**
 * Whether a line written in Chinese, Japanese, or Korean is in the caption: one of its runs of that script (two
 * characters or more, or one Han character, such as 卵) appears in it as written. Such a line has no spaces to split
 * words at and often an amount inside it (卵3個), so the word check found nothing, and a faithful copy was refused as
 * invented until the import failed (#1381).
 *
 * @param line - The answer's line.
 * @param caption - The caption.
 * @returns True when a run of the line is in the caption.
 */
function sharesScript(line: string, caption: string): boolean {
  return (line.match(CJK_RUN) ?? []).some(
    (run) => (run.length >= 2 || /\p{Script=Han}/u.test(run)) && caption.includes(run),
  );
}

/**
 * Checks an answer against the caption and the recipe box's limits.
 *
 * @param answer - The model's answer.
 * @param caption - The caption it was given.
 * @returns The recipe; `null` when the model found none; or what was wrong, to ask again.
 */
export function checkedRecipe(
  answer: Answer,
  caption: string,
): { readonly recipe: CaptionRecipe } | { readonly problems: readonly string[] } | null {
  if (!answer.found) return null;
  const problems: string[] = [];
  const title = answer.title?.trim() ?? "";
  if (title === "") problems.push("title is empty.");
  if (answer.servings !== null && (answer.servings < 1 || answer.servings > 100)) {
    problems.push("servings must be from 1 to 100, or null.");
  }
  for (const [name, value] of [
    ["prepMinutes", answer.prepMinutes],
    ["cookMinutes", answer.cookMinutes],
  ] as const) {
    if (value !== null && (value < 0 || value > MAX_MINUTES)) {
      problems.push(`${name} must be from 0 to ${String(MAX_MINUTES)}, or null.`);
    }
  }
  const captionWords = wordsOf(caption);
  const ingredientLines: string[] = [];
  answer.ingredients.forEach((group, groupIndex) => {
    const section = group.section?.trim().replace(/:$/, "") ?? "";
    if (section !== "") ingredientLines.push(`${section.slice(0, LIMITS.ingredientLength - 1)}:`);
    group.lines.forEach((line, index) => {
      const text = line.trim();
      if (text === "") return;
      // Every ingredient shares a word with the caption: a model that invents one is asked again.
      if (
        ![...wordsOf(text)].some((word) => captionWords.has(word)) &&
        !sharesScript(text, caption)
      ) {
        problems.push(
          `ingredients[${String(groupIndex)}].lines[${String(index)}] "${text}" isn't in the caption.`,
        );
      }
      ingredientLines.push(text.slice(0, LIMITS.ingredientLength));
    });
  });
  if (!ingredientLines.some((line) => !line.endsWith(":"))) problems.push("ingredients are empty.");
  const steps: ExtractedStep[] = answer.steps.flatMap((group) => {
    const section = group.section?.trim() ?? "";
    return group.steps
      .map((step) => step.trim())
      .filter((step) => step !== "")
      .map((step) => ({
        text: step.slice(0, LIMITS.stepLength),
        ...(section === "" ? {} : { section: section.slice(0, LIMITS.title) }),
      }));
  });
  if (problems.length > 0) return { problems };
  return {
    recipe: {
      title: title.slice(0, LIMITS.title),
      servings: answer.servings,
      prepMinutes: answer.prepMinutes,
      cookMinutes: answer.cookMinutes,
      ingredientLines: ingredientLines.slice(0, LIMITS.ingredientLines),
      steps: steps.slice(0, LIMITS.steps),
    },
  };
}

/**
 * Asks the model for the recipe in a caption (AI-6): an answer out of shape, or one that fails the checks, is asked
 * for again once, with what was wrong; then it fails.
 *
 * Network calls: one or two completions to the provider.
 *
 * @param client - The stored provider's client (`requireLlmClient`).
 * @param caption - The caption, alone.
 * @returns The recipe, or `null` when the model found none.
 * @throws UnavailableError with an `AI_ERROR_CODES` code: the provider's own failure, or `ai_bad_response` after a
 *   second answer that fails.
 */
export async function readRecipeText(
  client: LlmClient,
  caption: string,
): Promise<CaptionRecipe | null> {
  let note = "";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let answer: Answer;
    try {
      answer = await client.complete({
        system: recipeTextPrompt(),
        text: `${caption}${note}`,
        schema: answerSchema,
        name: "caption_recipe",
      });
    } catch (error) {
      // Only an answer out of shape is worth asking again; the provider's own failures go to the person as they are.
      if (
        !(error instanceof UnavailableError && error.code === "ai_bad_response") ||
        attempt === 2
      ) {
        throw error;
      }
      note =
        "\n\n(Your previous answer wasn't valid JSON in the schema. Answer again, in the schema.)";
      continue;
    }
    const checked = checkedRecipe(answer, caption);
    if (checked === null) return null;
    if ("recipe" in checked) return checked.recipe;
    if (attempt === 2) break;
    note = `\n\n(Your previous answer had problems: ${checked.problems.join(" ")} Answer again, fixing them.)`;
  }
  throw new UnavailableError(
    "The AI's answer wasn't usable twice running. Try again.",
    "ai_bad_response",
  );
}
