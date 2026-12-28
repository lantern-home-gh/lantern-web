// messages.ts: what an import failure says in a problem's detail. The app shows its own words for each code; these are
// for the API and the logs. Where a site refuses or doesn't answer, they suggest typing the recipe in.

import type { RecipeImportErrorCode } from "@app/shared";
import { ValidationFailedError } from "../errors";

/** One sentence per code. */
export const RECIPE_IMPORT_MESSAGES: Readonly<Record<RecipeImportErrorCode, string>> = {
  import_disabled:
    "Importing recipes from links is off; an admin can turn it on in Settings, Household.",
  too_many_imports: "That's a lot of imports in an hour; try again later.",
  invalid_link: "That isn't a web link Lantern can open.",
  private_address: "That link points inside a private network, which Lantern doesn't fetch from.",
  not_found: "That page doesn't exist any more.",
  forbidden: "That site won't let Lantern read the page; add the recipe by hand instead.",
  rate_limited: "That site is turning requests away for now; try later, or add the recipe by hand.",
  timeout: "That site took too long to answer; try again, or add the recipe by hand.",
  unreachable: "That site couldn't be reached; check the link, or add the recipe by hand.",
  too_large: "That page is too large to read.",
  not_html: "That link isn't a web page.",
  server_error: "That site had a problem answering; try again later.",
  no_caption: "Lantern couldn't get that post's whole caption for the AI to read.",
  no_recipe_in_text: "The AI found no recipe in that caption.",
  too_many_readings: "That's a lot of reading for one hour. Try again later.",
};

/**
 * The error an import fails with.
 *
 * @param code - Why.
 * @returns A 422 with the code and its sentence.
 */
export function toImportError(code: RecipeImportErrorCode): ValidationFailedError {
  return new ValidationFailedError(RECIPE_IMPORT_MESSAGES[code], code);
}
