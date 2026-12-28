// import.ts: adding a recipe by pasting a link, in one request: the page is fetched (fetch.ts), its recipe read
// (extract/), the photo downloaded and re-encoded (images/), and the recipe saved.

// It runs only while an admin has turned recipe import on, since it reaches out to a site (SPEC Section 9), and within
// limits, since every import is a fetch on someone's behalf (docs/decisions/243-recipe-import.md). Reading a post's
// caption with AI (AI-6, docs/decisions/1012-caption-ai.md) is the same import, its caption sent to the provider.

import {
  Temporal,
  nowInstant,
  normalizeSourceUrl,
  sectionedLines,
  type RecipeImportResult,
} from "@app/shared";
import { requireLlmClient, type AiDependencies } from "../ai/provider";
import { readRecipeText } from "../ai/recipe-text";
import type { Db } from "../db";
import { RECIPE_INCLUDE } from "../db/recipes";
import { readCommitted } from "../db/transaction";
import { AttemptLimiter } from "../devices/elevation";
import { removePhotoFiles } from "../files/photos";
import { getHouseholdSettings } from "../household/household";
import { downloadImage } from "../images/download";
import { authorize } from "../permissions";
import { storeRecipePhoto, type StoredPhoto } from "../photos/store";
import type { Principal } from "../principal";
import { captionPostOf, extractRecipe } from "../recipes/extract/extract";
import { RecipeFetchError, fetchRecipePage } from "../recipes/fetch";
import { toImportError } from "../recipes/messages";
import { keepImportRead, savedText, type ImportReadInput } from "./import-reads";
import { importLimitKey } from "./limit-key";
import { RECIPE_RETRY, insertRecipe, recipeSummary } from "./recipes";

/** Imports allowed per person (or display) per hour: plenty for a household, and a cap on fetching for anyone. */
export const importLimiter = new AttemptLimiter(20, 3600);

/** Readings with AI allowed per person (or display) per hour (#1010's answer): each one is a request to the provider. */
export const readingLimiter = new AttemptLimiter(20, 3600);

/** Imports running at once in this process; more wait for none and are refused, as a page fetch can take seconds. */
const MAX_RUNNING = 2;
let running = 0;
/** Readings with AI at once, counted apart, since one can wait minutes on a model on the household's own server. */
let reading = 0;

/** The longest link imported. */
const MAX_LINK = 2048;

/** How many of the page's images are tried for the photo. */
const PHOTO_CANDIDATES = 2;

export interface ImportOptions {
  /** Lantern's version, for the user agent. */
  readonly version: string;
  /** Hosts allowed to resolve to private addresses (APP_ALLOW_PRIVATE_FETCH); the environment's by default. */
  readonly allowPrivateHosts?: readonly string[];
  /** For tests: the limiter; the process's own by default. */
  readonly limiter?: AttemptLimiter;
  /** For tests: the deadline for the whole import; 20 seconds. */
  readonly deadlineMs?: number;
  /** For tests: the page fetch's own deadline. */
  readonly pageTimeoutMs?: number;
  /** The current instant; tests inject one. */
  readonly now?: Temporal.Instant;
}

/**
 * The link as a URL, when it is one Lantern imports.
 *
 * @param link - As pasted.
 * @returns The URL, or null for anything but http(s) of up to 2,048 characters.
 */
function parseLink(link: string): URL | null {
  if (link.length > MAX_LINK) return null;
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Downloads and keeps the first of the page's images that works.
 *
 * @param db - The database client.
 * @param imageUrls - The page's images, best first.
 * @param context - The page's address (the Referer), the deadline, and the fetch's options.
 * @param context.referer - The page's final address.
 * @param context.signal - The import's deadline.
 * @param context.options - The version and allowlist.
 * @returns The stored photo and `stored`; null and `none` without candidates, or `failed` when none worked.
 */
async function keepPhoto(
  db: Db,
  imageUrls: readonly string[],
  context: {
    referer: string;
    signal: AbortSignal;
    options: ImportOptions;
  },
): Promise<{ readonly photo: StoredPhoto | null; readonly outcome: "stored" | "none" | "failed" }> {
  const candidates = imageUrls.slice(0, PHOTO_CANDIDATES);
  for (const url of candidates) {
    try {
      const bytes = await downloadImage(url, {
        version: context.options.version,
        referer: context.referer,
        signal: context.signal,
        ...(context.options.allowPrivateHosts === undefined
          ? {}
          : { allowPrivateHosts: context.options.allowPrivateHosts }),
      });
      const photo = await storeRecipePhoto(db, bytes, {
        sourceRef: url,
      });
      return { photo, outcome: "stored" };
    } catch {
      // A missing, refused, or unreadable image doesn't stop the import; the next candidate, or none.
    }
  }
  return { photo: null, outcome: candidates.length === 0 ? "none" : "failed" };
}

/**
 * Fetches the page a link names.
 *
 * @param db - The database client, for the household's language.
 * @param url - The link.
 * @param options - The version, the allowlist, and the page's deadline.
 * @param signal - The import's deadline.
 * @returns The page and its final address.
 * @throws ValidationFailedError with the fetch's code.
 */
async function fetchPage(
  db: Db,
  url: URL,
  options: ImportOptions,
  signal: AbortSignal,
): Promise<{ readonly html: string; readonly finalUrl: string }> {
  try {
    return await fetchRecipePage(url.href, {
      locale: (await db.household.findFirst({ select: { locale: true } }))?.locale ?? "en",
      version: options.version,
      signal,
      ...(options.allowPrivateHosts === undefined
        ? {}
        : { allowPrivateHosts: options.allowPrivateHosts }),
      ...(options.pageTimeoutMs === undefined ? {} : { timeoutMs: options.pageTimeoutMs }),
    });
  } catch (error) {
    if (error instanceof RecipeFetchError) throw toImportError(error.code);
    throw error;
  }
}

/**
 * The household's live recipe from a link, if it has one.
 *
 * @param db - The database client.
 * @param principal - Who imports it, for their own rating.
 * @param sourceUrl - The normalized link.
 * @returns `exists` with the recipe, or null.
 */
async function knownRecipe(
  db: Db,
  principal: Principal,
  sourceUrl: string,
): Promise<RecipeImportResult | null> {
  const known = await db.recipe.findFirst({
    where: { sourceUrl, deletedAt: null },
    include: RECIPE_INCLUDE,
  });
  return known === null
    ? null
    : { status: "exists", recipe: await recipeSummary(db, principal, known) };
}

/**
 * Keeps the first photo that works and saves the recipe as an import; the photo goes if the recipe isn't saved.
 *
 * @param db - The database client.
 * @param principal - Who imported it.
 * @param input - The recipe, and whether the AI read it.
 * @param input.recipe - The recipe's fields, as `insertRecipe` takes them.
 * @param input.ai - Whether the AI read it from a caption.
 * @param input.read - What to keep of how it was read, for a recipe Lantern's own rules read (FB-5).
 * @param photos - The photo candidates, the page's final address, the deadline, and the fetch's options.
 * @param photos.imageUrls - The candidates, best first.
 * @param photos.referer - The page's final address.
 * @param photos.signal - The import's deadline.
 * @param photos.options - The version and allowlist.
 * @returns The saved recipe and what became of its photo.
 * @throws ConflictError `retry` after repeated deadlocks with product edits.
 */
async function saveImport(
  db: Db,
  principal: Principal,
  input: {
    readonly recipe: Parameters<typeof insertRecipe>[2];
    readonly ai: boolean;
    /**
     * What to keep of how it was read (FB-5): the link, the importer, the caption, and what the page didn't say. The
     * recipe as saved is what was read, since the editor opens with it. None for a recipe the AI read.
     */
    readonly read?: Omit<ImportReadInput, "outcome" | "recipeId" | "read"> & {
      readonly servings: number | null;
      readonly photo: boolean;
    };
  },
  photos: {
    readonly imageUrls: readonly string[];
    readonly referer: string;
    readonly signal: AbortSignal;
    readonly options: ImportOptions;
  },
) {
  // Before the transaction: downloads and re-encoding take seconds, and files can't roll back.
  const { photo, outcome } = await keepPhoto(db, photos.imageUrls, photos);
  try {
    const recipe = await readCommitted(db, RECIPE_RETRY, async (tx) => {
      const saved = await insertRecipe(tx, principal, input.recipe, {
        action: "recipe.import",
        photoId: photo?.id ?? null,
        ai: input.ai,
      });
      if (input.read !== undefined) {
        const row = await tx.recipe.findUniqueOrThrow({ where: { id: saved.id } });
        const { servings, photo: found, ...where } = input.read;
        await keepImportRead(tx, {
          ...where,
          outcome: "imported",
          recipeId: saved.id,
          read: { ...savedText(row), servings, photo: found },
        });
      }
      return saved;
    });
    return { recipe, outcome };
  } catch (error) {
    if (photo !== null) {
      await db.photo.delete({ where: { id: photo.id } }).catch(() => undefined);
      await removePhotoFiles(photo.id).catch(() => undefined);
    }
    throw error;
  }
}

/**
 * Imports a recipe from a link.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param link - The link as pasted.
 * @param options - Lantern's version, and, for tests, the limiter, deadlines, and allowlist.
 * @returns `imported` with the recipe; `exists` when the household has a recipe from this link (nothing fetched); or
 *   `no_recipe` with what manual entry starts from (no recipe saved).
 * @throws ForbiddenError first; then ValidationFailedError with `import_disabled` while import is off (before any limit
 *   or fetch), `too_many_imports`, `invalid_link`, or the page fetch's code (`private_address`, `not_found`,
 *   `forbidden`, `rate_limited`, `timeout`, `unreachable`, `too_large`, `not_html`, `server_error`); ConflictError
 *   `retry` after repeated deadlocks with product edits.
 *
 * Side effects: fetches the page and up to two images through the SSRF guard; writes the photo's files and row, the
 * `recipe`, its lines' `product` and `product_key` rows when new (LST-10), and `audit_log` (`recipe.import`);
 * publishes `recipe` and `product` notices. The photo is removed if the recipe isn't saved. Keeps what was read as a
 * `recipe_import_read` row for `imported` and `no_recipe` (FB-5).
 */
export async function importRecipeFromUrl(
  db: Db,
  principal: Principal,
  link: string,
  options: ImportOptions,
): Promise<RecipeImportResult> {
  authorize(principal, "activities.write");
  if (!(await getHouseholdSettings(db)).recipeImport) throw toImportError("import_disabled");
  const limiter = options.limiter ?? importLimiter;
  if (!limiter.allow(importLimitKey(principal), options.now ?? nowInstant())) {
    throw toImportError("too_many_imports");
  }
  const url = parseLink(link.trim());
  if (url === null) throw toImportError("invalid_link");
  const sourceUrl = normalizeSourceUrl(url.href);
  const existing = await knownRecipe(db, principal, sourceUrl);
  if (existing !== null) return existing;

  if (running >= MAX_RUNNING) throw toImportError("too_many_imports");
  running += 1;
  try {
    const signal = AbortSignal.timeout(options.deadlineMs ?? 20_000);
    const page = await fetchPage(db, url, options, signal);
    const draft = await extractRecipe(page.html, page.finalUrl);
    if (!draft.found) {
      await keepImportRead(db, {
        link: sourceUrl,
        importer: importLimitKey(principal),
        outcome: "no_recipe",
        caption: draft.notes ?? null,
        read: {
          title: draft.title,
          ingredientLines: [...(draft.ingredientLines ?? [])],
          steps: sectionedLines(draft.steps ?? [], (step) => step.text),
          servings: null,
          photo: false,
        },
      });
      return {
        status: "no_recipe",
        title: draft.title,
        sourceUrl,
        ingredientLines: [...(draft.ingredientLines ?? [])],
        steps: [...(draft.steps ?? [])],
        ...(draft.notes === undefined ? {} : { notes: draft.notes }),
      };
    }
    // The page may name itself differently from the link pasted (a short link, a redirect, tracking): the recipe is
    // stored under its canonical link, so that is checked too, before any image is fetched.
    const canonical = normalizeSourceUrl(draft.canonicalUrl);
    if (canonical !== sourceUrl) {
      const known = await knownRecipe(db, principal, canonical);
      if (known !== null) return known;
    }
    const { recipe, outcome } = await saveImport(
      db,
      principal,
      {
        recipe: {
          title: draft.title,
          sourceUrl: canonical,
          servings: draft.servings ?? 4,
          yieldText: draft.yieldText,
          prepMinutes: draft.prepMinutes,
          cookMinutes: draft.cookMinutes,
          totalMinutes: draft.totalMinutes,
          ingredientLines: [...draft.ingredientLines],
          steps: [...draft.steps],
          tags: [...draft.tags],
        },
        ai: false,
        read: {
          link: canonical,
          importer: importLimitKey(principal),
          caption: draft.caption ?? null,
          servings: draft.servings,
          photo: draft.imageUrls.length > 0,
        },
      },
      { imageUrls: draft.imageUrls, referer: page.finalUrl, signal, options },
    );
    return { status: "imported", recipe, photo: outcome, servingsGuessed: draft.servings === null };
  } finally {
    running -= 1;
  }
}

/**
 * Reads a TikTok, Instagram, Facebook, or YouTube post's caption into a recipe with the AI provider (AI-6), when the
 * caption rules found none: the same fetch, cover, and save as a link import, the caption alone sent to the provider,
 * and the post's own title, where it has one, kept as the recipe's. Saved straight away, then opened in the editor to
 * check.
 *
 * Network calls: the page and up to two images through the SSRF guard, then one or two completions to the provider,
 * which can take minutes with a model on the household's own server.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param link - The link as pasted.
 * @param options - Lantern's version, the provider's dependencies, and, for tests, the limiters, deadlines, and
 *   allowlist.
 * @returns `imported` with the recipe, or `exists` when the household has a recipe from this post (nothing sent).
 * @throws ForbiddenError first; ValidationFailedError `import_disabled` while import is off; ConflictError `ai_off`
 *   with the provider at None; ValidationFailedError `too_many_readings`, `invalid_link`, the page fetch's code,
 *   `no_caption` for a page that isn't one of those posts with a caption, or whose caption was found only in part, or
 *   `no_recipe_in_text` when the AI found none;
 *   UnavailableError with the provider's code; ConflictError `retry` after repeated deadlocks.
 *
 * Side effects: as {@link importRecipeFromUrl}, the audit's `recipe.import` marked `ai: true`.
 */
export async function readRecipeWithAi(
  db: Db,
  principal: Principal,
  link: string,
  options: ImportOptions & AiDependencies & { readonly readingLimiter?: AttemptLimiter },
): Promise<RecipeImportResult> {
  authorize(principal, "activities.write");
  if (!(await getHouseholdSettings(db)).recipeImport) throw toImportError("import_disabled");
  const client = await requireLlmClient(db, options);
  const limiter = options.readingLimiter ?? readingLimiter;
  if (!limiter.allow(importLimitKey(principal), options.now ?? nowInstant())) {
    throw toImportError("too_many_readings");
  }
  const url = parseLink(link.trim());
  if (url === null) throw toImportError("invalid_link");
  const sourceUrl = normalizeSourceUrl(url.href);
  const existing = await knownRecipe(db, principal, sourceUrl);
  if (existing !== null) return existing;

  if (reading >= MAX_RUNNING) throw toImportError("too_many_readings");
  reading += 1;
  try {
    const signal = AbortSignal.timeout(options.deadlineMs ?? 20_000);
    const page = await fetchPage(db, url, options, signal);
    const post = await captionPostOf(page.html, page.finalUrl);
    // A caption cut off would be saved as a recipe missing its end, so it isn't sent.
    if (post === null || !post.complete || post.caption.trim() === "") {
      throw toImportError("no_caption");
    }
    const canonical = normalizeSourceUrl(post.postUrl ?? page.finalUrl);
    if (canonical !== sourceUrl) {
      const known = await knownRecipe(db, principal, canonical);
      if (known !== null) return known;
    }
    const read = await readRecipeText(client, post.caption);
    if (read === null) throw toImportError("no_recipe_in_text");
    // The page's deadline has long passed while the model read; the cover gets its own.
    const coverSignal = AbortSignal.timeout(options.deadlineMs ?? 20_000);
    const { recipe, outcome } = await saveImport(
      db,
      principal,
      {
        recipe: {
          // A YouTube video's own title names the dish; its description's first line often doesn't.
          title: post.title ?? read.title,
          sourceUrl: canonical,
          servings: read.servings ?? 4,
          yieldText: null,
          prepMinutes: read.prepMinutes,
          cookMinutes: read.cookMinutes,
          totalMinutes:
            read.prepMinutes !== null && read.cookMinutes !== null
              ? read.prepMinutes + read.cookMinutes
              : null,
          ingredientLines: [...read.ingredientLines],
          steps: [...read.steps],
          tags: [],
        },
        ai: true,
      },
      { imageUrls: post.imageUrls, referer: page.finalUrl, signal: coverSignal, options },
    );
    return { status: "imported", recipe, photo: outcome, servingsGuessed: read.servings === null };
  } finally {
    reading -= 1;
  }
}
