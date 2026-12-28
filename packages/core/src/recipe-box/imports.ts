// imports.ts: importing a recipe box: a box's recipes listed for an admin to choose from, an import started for the
// worker, and the worker's run, which copies each recipe into Lantern's box with its progress.

import { createHash } from "node:crypto";
import {
  Temporal,
  normalizeSourceUrl,
  nowInstant,
  recipeBoxErrorCodeSchema,
  type RecipeBoxConnection,
  type RecipeBoxImport,
  type RecipeBoxImportStart,
  type RecipeBoxService,
} from "@app/shared";
import * as z from "zod";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey, encryptSecret } from "../crypto";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import { ConflictError, UnavailableError, ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { createMealieRecipeSource } from "../integrations/mealie/recipes";
import { createTandoorRecipeSource } from "../integrations/tandoor/recipes";
import { sendJob } from "../jobs/queue";
import { RECIPE_RETRY, insertRecipe } from "../meals/recipes";
import { authorize } from "../permissions";
import { storeRecipePhoto } from "../photos/store";
import type { Principal } from "../principal";
import type { BoxRecipe, BoxRecipeSummary, RecipeBoxSource } from "./source";

/** The key purpose for import tokens (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
export const RECIPE_BOX_TOKEN_PURPOSE = "recipe-box-token";

/** The worker's queue for imports. */
export const IMPORT_RECIPE_BOX_QUEUE = "import-recipe-box";

/** An import-recipe-box job's payload. */
export interface ImportRecipeBoxJob {
  readonly importId: string;
}

/** How often a run tells Settings how far it has got, in recipes. */
const PROGRESS_EVERY = 10;

/** How long the worker's job may run before pg-boss fails it, in seconds. */
const JOB_EXPIRY_SECONDS = 3600;

/**
 * How long a running import may go without saving before {@link failStaleBoxImports} takes it as stopped: the job's
 * expiry. A live run saves once it has listed the box and then every ten recipes, each call within its 15-second
 * timeout, so it never goes that long; only a run the worker lost does.
 */
const RUNNING_STALE_AFTER = { seconds: JOB_EXPIRY_SECONDS } as const;

/**
 * How long a queued import may wait before it is taken as lost: a day, since it may wait its turn behind other imports
 * (one runs at a time) or for a worker that was down, but not that long.
 */
const QUEUED_STALE_AFTER = { hours: 24 } as const;

/** What reaching a box needs, and what tests replace. */
export interface RecipeBoxDependencies {
  readonly fetch?: typeof fetch;
  /** APP_SECRET_KEY; the environment's by default. */
  readonly secret?: string;
  /** Hands an import to the worker; `sendJob` by default. */
  readonly queue?: (job: ImportRecipeBoxJob) => Promise<void>;
  /** Makes a photo's renditions; sharp by default. */
  readonly render?: Parameters<typeof storeRecipePhoto>[2]["render"];
}

/**
 * The source for a service.
 *
 * @param service - The service.
 * @param connection - Its address and token.
 * @param connection.address - The address.
 * @param connection.token - The token.
 * @param doFetch - The fetch.
 * @returns The source.
 */
function sourceFor(
  service: RecipeBoxService,
  connection: { readonly address: string; readonly token: string },
  doFetch: typeof fetch | undefined,
): RecipeBoxSource {
  return service === "mealie"
    ? createMealieRecipeSource(connection, { fetch: doFetch })
    : createTandoorRecipeSource(connection, { fetch: doFetch });
}

/**
 * The id an imported recipe takes: a version-8 UUID from its service, address, and id there, so the same recipe
 * imported again finds itself, and a run that stops part way writes, when run again, only what's missing.
 *
 * @param service - The service.
 * @param address - The box's address, as stored.
 * @param remoteId - The recipe's id in the box.
 * @returns The id.
 */
export function importedRecipeId(service: string, address: string, remoteId: string): string {
  const hex = createHash("sha256")
    .update(`${service}/${address}/${remoteId}`)
    .digest("hex")
    .slice(0, 32);
  // The variant's two high bits are 10 (RFC 9562, 4.1), so the 17th digit is one of 8, 9, a, or b.
  const variant = "89ab".charAt(Number.parseInt(hex.charAt(16), 16) % 4);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The address as stored: without a trailing slash, so one box's recipes take the same ids each time.
 *
 * @param address - As entered.
 * @returns The address.
 */
const normalAddress = (address: string) => address.trim().replace(/\/+$/, "");

/**
 * An import as Settings follows it.
 *
 * @param row - The row.
 * @returns The import, without its token.
 */
function toView(row: Prisma.RecipeBoxImportGetPayload<object>): RecipeBoxImport {
  return {
    id: row.id,
    service: row.service,
    address: row.address,
    status: row.status,
    total: row.total,
    imported: row.imported,
    skipped: row.skipped,
    failed: row.failed,
    errorCode: recipeBoxErrorCodeSchema.nullable().catch(null).parse(row.errorCode),
    createdAt: toInstant(row.createdAt),
  };
}

/**
 * A box's recipes, for an admin to choose from; which also tests the address and token.
 *
 * Network calls: the box's recipe list.
 *
 * @param principal - Admins only (`settings.manage`).
 * @param input - The service, its address, and the token.
 * @param deps - The fetch.
 * @returns The recipes.
 * @throws ForbiddenError for anyone but an admin; ValidationFailedError with the service's failure (`box_unauthorized`,
 *   `box_unreachable`, ...).
 */
export async function listBoxRecipes(
  principal: Principal,
  input: RecipeBoxConnection,
  deps: RecipeBoxDependencies = {},
): Promise<BoxRecipeSummary[]> {
  authorize(principal, "settings.manage");
  const source = sourceFor(
    input.service,
    { address: normalAddress(input.address), token: input.token },
    deps.fetch,
  );
  try {
    return await source.recipes();
  } catch (error) {
    // A failed test is the admin's input to fix, as list sync's is: a 422 with the service's code.
    if (!(error instanceof UnavailableError)) throw error;
    throw new ValidationFailedError(error.message, error.code);
  }
}

/**
 * Starts an import: saves it queued, its token encrypted, and hands it to the worker once that has committed.
 *
 * Side effects: creates the `recipe_box_import` row; audits `recipe_box.import` with the service and address, never
 * the token; publishes a `recipe_box_import` notice; queues an `import-recipe-box` job.
 *
 * @param db - The database client.
 * @param principal - An admin signed in (`settings.manage`), whom its recipes are added by.
 * @param input - The connection and the recipes chosen, or null for all.
 * @param deps - The secret and the queue.
 * @returns The import, queued.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function startBoxImport(
  db: Db,
  principal: Principal,
  input: RecipeBoxImportStart,
  deps: RecipeBoxDependencies = {},
): Promise<RecipeBoxImport> {
  authorize(principal, "settings.manage");
  if (principal.kind !== "user") throw new ValidationFailedError("Sign in to import a recipe box.");
  const key = deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", RECIPE_BOX_TOKEN_PURPOSE);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.recipeBoxImport.create({
      data: {
        service: input.service,
        address: normalAddress(input.address),
        tokenEncrypted: encryptSecret(key, input.token),
        recipeIds: input.recipeIds ?? undefined,
        startedByUserId: principal.userId,
        startedByMemberId: principal.memberId,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "recipe_box.import",
      entity: "recipe_box_import",
      entityId: created.id,
      diff: {
        service: created.service,
        address: created.address,
        recipes: input.recipeIds?.length ?? "all",
      },
    });
    await publishChange(tx, ["recipe_box_import"], [created.id]);
    return created;
  });
  // After the transaction that saved it, so the job finds it; not retried, since a run records its own failure.
  try {
    await (
      deps.queue ??
      ((job) =>
        sendJob(IMPORT_RECIPE_BOX_QUEUE, job, {
          retryLimit: 0,
          expireInSeconds: JOB_EXPIRY_SECONDS,
        }).then(() => undefined))
    )({ importId: row.id });
  } catch (error) {
    // No job will run it, so left queued it would keep the token and show as waiting for good: it ends interrupted,
    // its token cleared. Should that write fail too, the daily purge's `failStaleBoxImports` ends it a day on.
    await interruptImports(db, { id: row.id, status: "queued" }).catch(() => undefined);
    throw error;
  }
  return toView(row);
}

/**
 * Ends imports as failed with `box_interrupted` and clears their tokens, in one statement, so a run finishing at the
 * same moment keeps its own outcome.
 *
 * Side effects: updates the `recipe_box_import` rows matched that are still queued or running; publishes a
 * `recipe_box_import` notice for them.
 *
 * @param db - The database client.
 * @param where - Which imports.
 * @returns How many ended.
 */
async function interruptImports(db: Db, where: Prisma.RecipeBoxImportWhereInput): Promise<number> {
  return db.$transaction(async (tx) => {
    const ended = await tx.recipeBoxImport.updateManyAndReturn({
      where: { AND: [where, { status: { in: ["queued", "running"] } }] },
      data: { status: "failed", errorCode: "box_interrupted", tokenEncrypted: null },
      select: { id: true },
    });
    if (ended.length > 0) {
      await publishChange(
        tx,
        ["recipe_box_import"],
        ended.map((row) => row.id),
      );
    }
    return ended.length;
  });
}

/**
 * Ends imports a run left unfinished: running with no progress saved for the job's expiry (the worker restarted or was
 * killed mid-run, and the job isn't retried), or queued for a day (its job lost). Each ends failed with
 * `box_interrupted`, and its token is cleared, since nothing will run it again. Run by the daily purge job.
 *
 * Side effects: updates those `recipe_box_import` rows; publishes a `recipe_box_import` notice for them.
 *
 * @param db - The database client.
 * @param options - The current instant, for tests.
 * @param options.now - Now; the real one by default.
 * @returns How many ended.
 */
export async function failStaleBoxImports(
  db: Db,
  options: { readonly now?: Temporal.Instant } = {},
): Promise<number> {
  const now = options.now ?? nowInstant();
  return interruptImports(db, {
    OR: [
      { status: "running", updatedAt: { lt: fromInstant(now.subtract(RUNNING_STALE_AFTER)) } },
      { status: "queued", updatedAt: { lt: fromInstant(now.subtract(QUEUED_STALE_AFTER)) } },
    ],
  });
}

/**
 * The newest ten imports.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The imports, the newest first.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function listBoxImports(db: Db, principal: Principal): Promise<RecipeBoxImport[]> {
  authorize(principal, "settings.manage");
  const rows = await db.recipeBoxImport.findMany({ orderBy: { createdAt: "desc" }, take: 10 });
  return rows.map(toView);
}

/** The ids chosen, as stored. */
const chosenSchema = z.array(z.string()).nullable().catch(null);

/** What a run counts. */
interface Counts {
  imported: number;
  skipped: number;
  failed: number;
}

/**
 * Runs an import: claims it, reads the box's recipes (the chosen ones, or all), and copies each into Lantern's box, as
 * a recipe added by the admin who started it. A recipe is skipped when it was imported before (its id, from its
 * service, address, and id there, is taken, deleted or not) or when a live recipe has its source link. One that can't
 * be read or saved is counted as failed and the rest go on; the service refusing the token or going away stops the
 * run as failed with its code. A photo that can't be read never stops its recipe. Progress is saved, with a notice,
 * every ten recipes; the token is cleared at the end, however the run ends.
 *
 * Network calls: the box's list (when importing all), each recipe, and each photo. Side effects: the import's row;
 * each recipe, its photo's files and row, and its lines' products (`insertRecipe`, audited `recipe.import`);
 * `recipe_box_import`, `recipe`, and `product` notices.
 *
 * @param db - The database client.
 * @param importId - The import.
 * @param deps - The fetch, the secret, and the renderer.
 * @returns How it ended, or null when it wasn't queued (already run, or another worker has it).
 * @throws Whatever isn't the service's failure (a database error), for the job to fail, once the import has ended as
 *   failed with `box_interrupted` and its token is cleared.
 */
export async function runBoxImport(
  db: Db,
  importId: string,
  deps: RecipeBoxDependencies = {},
): Promise<"done" | "failed" | null> {
  const claimed = await db.recipeBoxImport.updateMany({
    where: { id: importId, status: "queued" },
    data: { status: "running" },
  });
  if (claimed.count === 0) return null;
  const counts: Counts = { imported: 0, skipped: 0, failed: 0 };
  const save = async (data: Prisma.RecipeBoxImportUpdateInput) => {
    await db.$transaction(async (tx) => {
      await tx.recipeBoxImport.update({ where: { id: importId }, data: { ...counts, ...data } });
      await publishChange(tx, ["recipe_box_import"], [importId]);
    });
  };
  const finish = async (code: string | null) => {
    await save({
      status: code === null ? "done" : "failed",
      errorCode: code,
      tokenEncrypted: null,
    });
    return code === null ? ("done" as const) : ("failed" as const);
  };
  const copy = async (): Promise<"done" | "failed"> => {
    const row = await db.recipeBoxImport.findUniqueOrThrow({ where: { id: importId } });
    let token: string;
    try {
      token = decryptSecret(
        deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", RECIPE_BOX_TOKEN_PURPOSE),
        row.tokenEncrypted ?? "",
      );
    } catch {
      return finish("box_unauthorized");
    }
    const source = sourceFor(row.service, { address: row.address, token }, deps.fetch);
    // The admin who started it adds the recipes, as if they had typed them.
    const principal: Principal = {
      kind: "user",
      userId: row.startedByUserId,
      memberId: row.startedByMemberId,
      role: "admin",
    };
    try {
      const ids =
        chosenSchema.parse(row.recipeIds) ?? (await source.recipes()).map((recipe) => recipe.id);
      await save({ total: ids.length });
      for (const [index, remoteId] of ids.entries()) {
        counts[await importOne(db, source, principal, row, remoteId, deps)] += 1;
        if ((index + 1) % PROGRESS_EVERY === 0) await save({});
      }
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
      return finish(recipeBoxErrorCodeSchema.catch("box_unreachable").parse(error.code));
    }
    return finish(null);
  };
  try {
    return await copy();
  } catch (error) {
    // Anything else that stops the run (a database error, a bug) ends it too: the job isn't retried, so a row left
    // running would show as running and keep the token for good. Should that write fail as well (the database gone),
    // the daily purge's `failStaleBoxImports` ends it at its next run after the job's expiry.
    await finish("box_interrupted").catch(() => undefined);
    throw error;
  }
}

/**
 * Copies one recipe, for {@link runBoxImport}.
 *
 * @param db - The database client.
 * @param source - The box.
 * @param principal - Whom the recipe is added by.
 * @param row - The import.
 * @param row.service - Its service.
 * @param row.address - Its address.
 * @param remoteId - The recipe's id in the box.
 * @param deps - The renderer.
 * @returns What became of it.
 * @throws UnavailableError when the service refuses the token or can't be reached, which stops the run.
 */
async function importOne(
  db: Db,
  source: RecipeBoxSource,
  principal: Principal,
  row: { readonly service: RecipeBoxService; readonly address: string },
  remoteId: string,
  deps: RecipeBoxDependencies,
): Promise<keyof Counts> {
  const id = importedRecipeId(row.service, row.address, remoteId);
  if ((await db.recipe.findUnique({ where: { id }, select: { id: true } })) !== null) {
    return "skipped";
  }
  let recipe: BoxRecipe;
  try {
    recipe = await source.recipe(remoteId);
  } catch (error) {
    // One recipe gone or unreadable is that recipe's failure; a refused token or a server gone is the run's.
    if (
      error instanceof UnavailableError &&
      (error.code === "box_not_found" || error.code === "box_bad_response")
    ) {
      return "failed";
    }
    throw error;
  }
  if (recipe.sourceUrl !== null) {
    const linked = await db.recipe.findFirst({
      where: { sourceUrl: normalizeSourceUrl(recipe.sourceUrl), deletedAt: null },
      select: { id: true },
    });
    if (linked !== null) return "skipped";
  }
  let photoId: string | null = null;
  if (recipe.photoPath !== null) {
    try {
      const bytes = await source.photo(recipe.photoPath);
      photoId = (
        await storeRecipePhoto(db, bytes, {
          sourceRef: `${row.address}${recipe.photoPath}`.slice(0, 2048),
          ...(deps.render === undefined ? {} : { render: deps.render }),
        })
      ).id;
    } catch {
      // A missing or unreadable photo never stops its recipe; the purge removes one stored for a recipe not saved.
    }
  }
  try {
    await readCommitted(db, RECIPE_RETRY, (tx) =>
      insertRecipe(
        tx,
        principal,
        {
          id,
          title: recipe.title,
          sourceUrl: recipe.sourceUrl,
          ...(recipe.servings === null ? {} : { servings: recipe.servings }),
          yieldText: recipe.yieldText,
          prepMinutes: recipe.prepMinutes,
          cookMinutes: recipe.cookMinutes,
          totalMinutes: recipe.totalMinutes,
          ingredientLines: [...recipe.ingredientLines],
          steps: [...recipe.steps],
          tags: [...recipe.tags],
          notes: recipe.notes,
        },
        // The service's rating becomes the importing admin's own (MEAL-3, #1804).
        { action: "recipe.import", photoId, rating: recipe.rating },
      ),
    );
  } catch (error) {
    // Another run took the id first (two imports of one box at once).
    if (error instanceof ConflictError && error.code === "exists") return "skipped";
    if (error instanceof ConflictError) return "failed";
    throw error;
  }
  return "imported";
}
