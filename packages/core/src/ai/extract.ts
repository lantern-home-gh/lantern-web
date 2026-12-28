// extract.ts: structured extraction for AI import: a model reads pasted text, an email, a schedule, or a receipt and
// proposes events, list items, meals, and spending, which are validated and matched to the household before review.

// The model's answer is never trusted (AI-3): it comes back in a schema of plain strings, which this file checks (real
// dates, HH:MM times, a rule that starts with FREQ) and matches to the household's members, lists, and slots by name.
// An answer that fails is retried once with what was wrong, then fails for the review screen to show. Nothing is
// written here: applying is #835's, after review (AI-4).

import {
  MEAL_PROPOSAL_MAX,
  readStatementAmount,
  Temporal,
  type EventProposal,
  type ListItemProposal,
  type MealProposal,
  type Proposals,
  type SpendingProposal,
} from "@app/shared";
import * as z from "zod";
import { UnavailableError } from "../errors";
import type { LlmClient, LlmImage } from "../integrations/llm/client";

/** What the model is told about the household, and what its names are matched against. */
export interface ExtractionContext {
  /** Today on the household's clock, so "next Tuesday" can be worked out. */
  readonly today: Temporal.PlainDate;
  readonly timeZone: string;
  readonly members: readonly { readonly id: string; readonly name: string }[];
  readonly lists: readonly { readonly id: string; readonly name: string }[];
  readonly slots: readonly { readonly id: string; readonly name: string }[];
  /**
   * The importer's budget, for spending from a receipt (BUD-8): their categories, the currency's minor digits, and
   * whether the household writes the month first in a date. Left out when the budget is off or the importer has none,
   * and then spending isn't asked for or kept.
   */
  readonly budget?: {
    readonly categories: readonly { readonly id: string; readonly name: string }[];
    readonly digits: number;
    readonly monthFirst: boolean;
  };
}

/** The answer's shape, as the model fills it: strings and names only, which every provider's structured output takes. */
const answerSchema = z.object({
  events: z.array(
    z.object({
      title: z.string(),
      date: z.string().describe("The day it starts, YYYY-MM-DD"),
      startTime: z.string().nullable().describe("HH:MM, 24-hour; null for an all-day event"),
      endDate: z
        .string()
        .nullable()
        .describe("YYYY-MM-DD for an event over several days, else null"),
      endTime: z.string().nullable().describe("HH:MM, 24-hour, or null"),
      repeat: z
        .string()
        .nullable()
        .describe("An RFC 5545 RRULE without DTSTART, such as FREQ=WEEKLY;BYDAY=TU, or null"),
      location: z.string().nullable(),
      notes: z.string().nullable(),
      people: z.array(z.string()).describe("Names of the household's members it is for"),
    }),
  ),
  listItems: z.array(
    z.object({
      text: z.string(),
      list: z
        .string()
        .nullable()
        .describe("The name of the household's list it belongs on, or null"),
    }),
  ),
  meals: z.array(
    z.object({
      date: z.string().describe("YYYY-MM-DD"),
      slot: z.string().nullable().describe("The name of the household's meal slot, or null"),
      text: z.string().describe("The meal, as written"),
    }),
  ),
  spending: z.array(
    z.object({
      payee: z.string().nullable().describe("Who was paid: the store or business, or null"),
      date: z.string().describe("The day it was paid, YYYY-MM-DD"),
      total: z.string().describe("The total paid, digits with a point for decimals, such as 67.94"),
      category: z
        .string()
        .nullable()
        .describe("The name of the budget category it belongs in, or null"),
      // NOTE: a default, so a provider's schema still lists it as required (strict structured output wants every
      // field), while an answer from before #1774, as the recorded fixtures are, still reads with none.
      parts: z
        .array(
          z.object({
            category: z.string().nullable().describe("The budget category's name, or null"),
            total: z.string().describe("Its part of the total, digits with a point, such as 23.10"),
          }),
        )
        .default([])
        .describe(
          "When the items belong in more than one category, each one's total; otherwise empty",
        ),
    }),
  ),
});

type Answer = z.infer<typeof answerSchema>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The instructions, with what the model needs to know about the household and nothing more.
 *
 * @param context - Today, the zone, and the names to choose from.
 * @returns The system prompt.
 */
export function extractionPrompt(context: ExtractionContext): string {
  const names = (items: readonly { name: string }[]) =>
    items.length === 0 ? "none" : items.map((item) => item.name).join(", ");
  return [
    "You read material a family sent to their household calendar app, such as a school newsletter, a club's",
    "schedule, or a shopping note, and list what in it belongs in the app: events, list items, and planned meals.",
    "Propose only what the material says. Leave a field null when the material doesn't give it, and return empty",
    "lists when it holds nothing of a kind. A person reviews every proposal before anything is saved.",
    `Today is ${context.today.toLocaleString("en", { weekday: "long" })} ${context.today.toString()}, and times are`,
    `in ${context.timeZone}.`,
    `The household's members are: ${names(context.members)}. Name only these in "people".`,
    `Its lists are: ${names(context.lists)}. Its meal slots are: ${names(context.slots)}.`,
    ...(context.budget === undefined
      ? ['Leave "spending" empty.']
      : [
          'When the material is a receipt or a bill that was paid, list it once in "spending": who was paid (the',
          "store's name if the receipt shows one, else its first line), the day, and the total paid, with a point for",
          "decimals and no currency sign. Discounts are already in the total; don't add items up yourself.",
          `Its category is one of: ${names(context.budget.categories)}.`,
          'When its items belong in more than one of those categories, also list each category\'s total in "parts",',
          'adding up to the total exactly; leave "parts" empty when they all belong in one.',
          `Dates written with slashes in this household put the ${context.budget.monthFirst ? "month" : "day"} first.`,
        ]),
  ].join("\n");
}

/**
 * A name matched to the household's, ignoring case and spacing.
 *
 * @param name - The name the model gave.
 * @param items - The household's.
 * @returns The match's id, or null.
 */
function idOf(name: string | null, items: readonly { id: string; name: string }[]): string | null {
  if (name === null) return null;
  const key = name.trim().toLocaleLowerCase();
  return items.find((item) => item.name.trim().toLocaleLowerCase() === key)?.id ?? null;
}

/**
 * A date the model wrote, or null for one that isn't a real YYYY-MM-DD.
 *
 * @param text - The text.
 * @returns The date.
 */
function dateOf(text: string | null): Temporal.PlainDate | null {
  if (text === null || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  try {
    return Temporal.PlainDate.from(text, { overflow: "reject" });
  } catch {
    return null;
  }
}

/**
 * Checks an answer and matches it to the household.
 *
 * @param answer - The model's answer, in its schema.
 * @param context - The household's names.
 * @returns The proposals, or the problems found, for the retry to name.
 */
export function proposalsFrom(
  answer: Answer,
  context: ExtractionContext,
): { proposals: Proposals } | { problems: string[] } {
  const problems: string[] = [];
  const events: EventProposal[] = [];
  answer.events.forEach((event, index) => {
    const date = dateOf(event.date);
    const endDate = event.endDate === null ? null : dateOf(event.endDate);
    const times = [event.startTime, event.endTime].filter((time) => time !== null);
    const where = `events[${String(index)}]`;
    if (event.title.trim() === "") problems.push(`${where} has no title.`);
    if (date === null) problems.push(`${where}.date isn't a real YYYY-MM-DD date.`);
    if (event.endDate !== null && endDate === null) {
      problems.push(`${where}.endDate isn't a real date.`);
    }
    if (times.some((time) => !TIME.test(time))) {
      problems.push(`${where} has a time that isn't HH:MM.`);
    }
    if (event.repeat !== null && !/^FREQ=[A-Z]+/.test(event.repeat)) {
      problems.push(`${where}.repeat isn't an RRULE starting with FREQ=.`);
    } else if (event.repeat !== null && event.repeat.length > 500) {
      // The wire keeps a rule to 500 characters; asked again, the model can shorten it (#1338).
      problems.push(`${where}.repeat is longer than 500 characters.`);
    }
    if (date === null || (event.endDate !== null && endDate === null)) return;
    events.push({
      title: event.title.trim().slice(0, 200),
      date,
      startTime: event.startTime,
      endDate,
      endTime: event.endTime,
      rrule: event.repeat,
      location: event.location?.slice(0, 500) ?? null,
      notes: event.notes?.slice(0, 4000) ?? null,
      memberIds: [...new Set(event.people.flatMap((name) => idOf(name, context.members) ?? []))],
    });
  });
  const listItems: ListItemProposal[] = answer.listItems
    .filter((item) => item.text.trim() !== "")
    .map((item) => ({
      text: item.text.trim().slice(0, 200),
      listId: idOf(item.list, context.lists),
    }));
  const meals: MealProposal[] = [];
  answer.meals.forEach((meal, index) => {
    const date = dateOf(meal.date);
    if (date === null) {
      problems.push(`meals[${String(index)}].date isn't a real YYYY-MM-DD date.`);
      return;
    }
    if (meal.text.trim() === "") return;
    meals.push({
      date,
      slotId: idOf(meal.slot, context.slots),
      // A meal entry takes at most MEAL_PROPOSAL_MAX characters, so a longer one could never be applied (#1365).
      text: meal.text.trim().slice(0, MEAL_PROPOSAL_MAX).trim(),
    });
  });
  const spending = spendingFrom(answer, context, problems);
  return problems.length > 0 ? { problems } : { proposals: { events, listItems, meals, spending } };
}

/**
 * The spending an answer gives, checked: a real day and a total that reads as digits with a point, above zero, and a
 * receipt split across categories (#1774) as parts that read the same way and add up to the total exactly. Without a
 * budget in the context it's dropped, since the importer can't keep it.
 *
 * @param answer - The model's answer.
 * @param context - The household's names and the importer's budget.
 * @param problems - Where a problem found is added, for the retry to name.
 * @returns The spending proposals.
 */
function spendingFrom(
  answer: Answer,
  context: ExtractionContext,
  problems: string[],
): SpendingProposal[] {
  const { budget } = context;
  if (budget === undefined) return [];
  return answer.spending.flatMap((spent, index) => {
    const where = `spending[${String(index)}]`;
    const date = dateOf(spent.date);
    const amountOf = (text: string, field: string): bigint | null => {
      // Digits with a point only: "67,94" would read as thousands, so it's asked for again rather than guessed.
      const read = /^\d+(?:\.\d+)?$/.test(text.trim())
        ? readStatementAmount(text, ".", budget.digits)
        : null;
      if (read !== null && read > 0n) return read;
      problems.push(`${field} isn't digits with a point for decimals, above zero, such as 67.94.`);
      return null;
    };
    const total = amountOf(spent.total, `${where}.total`);
    if (date === null) problems.push(`${where}.date isn't a real YYYY-MM-DD date.`);
    // A receipt split across categories (#1774): each part a real amount, all of them the total, or asked for again.
    const parts = spent.parts.map((part, partIndex) => ({
      categoryId: idOf(part.category, budget.categories),
      amount: amountOf(part.total, `${where}.parts[${String(partIndex)}].total`),
    }));
    if (parts.some((part) => part.amount === null) || date === null || total === null) return [];
    const sum = parts.reduce((all, part) => all + (part.amount ?? 0n), 0n);
    if (parts.length > 0 && sum !== total) {
      problems.push(`${where}.parts add up to ${String(sum)}, not the total ${String(total)}.`);
      return [];
    }
    const payee = spent.payee?.trim().slice(0, 200) ?? "";
    const checkedParts = parts.map((part) => ({
      categoryId: part.categoryId,
      amount: Number(part.amount ?? 0n),
    }));
    return [
      {
        payee: payee === "" ? null : payee,
        date,
        amount: Number(total),
        // A split receipt's category is its first part's, so a screen before parts shows one of them.
        categoryId: checkedParts[0]?.categoryId ?? idOf(spent.category, budget.categories),
        parts: checkedParts.length > 1 ? checkedParts : [],
      },
    ];
  });
}

/**
 * Asks the model for proposals from some material (AI-2, AI-3): an answer that isn't in the schema, or that names a
 * date or time that can't be, is asked for again once, with what was wrong; then it fails.
 *
 * Network calls: one or two completions to the provider.
 *
 * @param client - The stored provider's client (`requireLlmClient`).
 * @param material - The text to read, and any images.
 * @param material.text - The text.
 * @param material.images - Images, for a model that reads them.
 * @param context - Today and the household's names.
 * @returns The proposals, matched to the household.
 * @throws UnavailableError with an `AI_ERROR_CODES` code: the provider's own failure, or `ai_bad_response` after a
 *   second answer that fails.
 */
export async function extractProposals(
  client: LlmClient,
  material: { readonly text: string; readonly images?: readonly LlmImage[] },
  context: ExtractionContext,
): Promise<Proposals> {
  const system = extractionPrompt(context);
  let note = "";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let answer: Answer;
    try {
      answer = await client.complete({
        system,
        text: `${material.text}${note}`,
        images: material.images,
        schema: answerSchema,
        name: "household_proposals",
      });
    } catch (error) {
      // Only an answer out of shape is worth asking again; the provider's own failures go to the import as they are.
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
    const checked = proposalsFrom(answer, context);
    if ("proposals" in checked) return checked.proposals;
    if (attempt === 2) break;
    note = `\n\n(Your previous answer had problems: ${checked.problems.join(" ")} Answer again, fixing them.)`;
  }
  throw new UnavailableError(
    "The AI's answer wasn't usable twice running. Try again, or with less material.",
    "ai_bad_response",
  );
}
