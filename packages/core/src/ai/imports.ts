// imports.ts: AI imports: material handed in (pasted text, a PDF or a photo, a forwarded email), read by the worker into
// proposals, and listed for review. Nothing an import proposes is written here; applying comes after review (apply.ts).

// The model can take a minute or more, so the request only queues the import and the worker runs it, one at a time,
// with an `ai_import` notice at each step. A run that fails records why (the provider's code, or `ai_off` once AI was
// turned off meanwhile) rather than throwing, so pg-boss doesn't retry a provider that refused it.

import {
  currencyForLocale,
  minorDigits,
  nowInstant,
  proportionAmounts,
  proposalsSchema,
  type AiImport,
  type AiImportError,
  type AiImportsResponse,
  type Proposals,
} from "@app/shared";
import * as z from "zod";
import { budgetReader } from "../budget/access";
import { merchantMatcher } from "../budget/merchants";
import { publishChange } from "../changes/notify";
import { householdDate } from "../chores/schedule";
import { getHouseholdSettings } from "../household/household";
import type { Db, Tx } from "../db";
import { toInstant } from "../db/dates";
import { ConflictError, NotFoundError, UnavailableError } from "../errors";
import { uuidv7 } from "../ids";
import { sendJob } from "../jobs/queue";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import type { LlmImage } from "../integrations/llm/client";
import { extractProposals, type ExtractionContext } from "./extract";
import {
  importFileName,
  importImageType,
  readImportFile,
  receiveImportFile,
  removeImportFile,
  writeImportFile,
} from "./files";
import { requireLlmClient, storedLlmClient, type AiDependencies } from "./provider";

/** The worker's queue for running imports. */
export const RUN_AI_IMPORT_QUEUE = "run-ai-import";

/** A run-ai-import job's payload. */
export interface RunAiImportJob {
  readonly importId: string;
}

/** Imports per page of the list. */
const PAGE = 50;

/** The most of an email an import keeps, as much as pasted text may be. */
const MAX_INPUT = 100_000;

/** How much of the material a list shows. */
const PREVIEW = 200;

/** What starting an import depends on; tests replace the queue. */
export interface ImportDependencies extends AiDependencies {
  /** Hands an import to the worker; pg-boss by default. */
  readonly queue?: (job: RunAiImportJob) => Promise<void>;
  /** The environment, for APP_DATA_DIR, where files wait for the worker. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** What running an import depends on: the provider, where files are, and how a PDF is read. */
export interface RunDependencies extends AiDependencies {
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * A PDF's text, page by page. The worker passes pdf.js's (apps/worker), which stays out of the web's bundle; without
   * it a PDF fails as unreadable.
   */
  readonly readPdf?: (bytes: Uint8Array) => Promise<string>;
}

/** A queued file import's `input`: the stored file's name, shown as no preview until it is read. */
const STORED_FILE = /^[0-9a-f-]{36}\.(pdf|jpg|png|webp|gif)$/;

/** An import row as read. */
export interface AiImportRow {
  readonly id: string;
  readonly inputType: AiImport["inputType"];
  readonly input: string;
  readonly status: AiImport["status"];
  readonly proposals: unknown;
  readonly errorCode: string | null;
  readonly createdAt: Date;
}

/**
 * The file an import was started from, while its `input` still names it.
 *
 * SECURITY: only a PDF or photo import has one, and only under its own id. Pasted text can look like a stored file's
 * name, and import ids aren't secret (they're in lists and change notices), so going by the text's shape alone let an
 * adult read, or have the worker delete, another adult's private receipt (#2113).
 *
 * @param row - The import.
 * @returns The stored file's name, or null for an import of text or an email, or one whose file has been read.
 */
function storedFileOf(row: Pick<AiImportRow, "id" | "inputType" | "input">): string | null {
  const fromFile = row.inputType === "pdf" || row.inputType === "image";
  return fromFile && STORED_FILE.test(row.input) && row.input.startsWith(`${row.id}.`)
    ? row.input
    : null;
}

/**
 * An import on the wire.
 *
 * @param row - The row.
 * @returns The import: a preview of its material, and its proposals once read (null for proposals that no longer
 *   read, as from an older version).
 */
export function toAiImport(row: AiImportRow): AiImport {
  const proposals = row.proposals === null ? null : proposalsSchema.safeParse(row.proposals);
  return {
    id: row.id,
    inputType: row.inputType,
    preview: storedFileOf(row) === null ? row.input.slice(0, PREVIEW) : "",
    status: row.status,
    proposals: proposals?.success === true ? proposals.data : null,
    errorCode: (row.errorCode as AiImportError | null) ?? null,
    createdAt: toInstant(row.createdAt),
  };
}

/**
 * Starts an import of pasted text (AI-2): saved queued, and handed to the worker.
 *
 * Side effects: an `ai_import` row and notice, and a `run-ai-import` job.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`activities.write`).
 * @param text - The material.
 * @param deps - The queue and the provider's dependencies.
 * @returns The import, queued.
 * @throws ForbiddenError for anyone else; ConflictError `ai_off` while the provider is None.
 */
export async function startAiImport(
  db: Db,
  principal: Principal,
  text: string,
  deps: ImportDependencies = {},
): Promise<AiImport> {
  authorize(principal, "activities.write");
  // Refused before anything is saved: with AI off there is no import (AI-1).
  await requireLlmClient(db, deps);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.aiImport.create({
      data: {
        inputType: "text",
        input: text,
        startedByMemberId: principal.kind === "user" ? principal.memberId : null,
      },
    });
    await publishChange(tx, ["ai_import"], [created.id]);
    return created;
  });
  await (deps.queue ?? queueAiImport)({ importId: row.id });
  return toAiImport(row);
}

/**
 * Starts an import of a PDF or a photo of a paper schedule (AI-2): checked by its first bytes, stored for the worker,
 * saved queued, and handed to the worker. A photo needs a model that reads images; Lantern has no OCR of its own
 * (docs/decisions/838-photos-need-vision.md).
 *
 * Side effects: writes the file under `imports/`, an `ai_import` row and notice, and queues a run.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`activities.write`).
 * @param upload - The request's body: the file's bytes, read up to the limit.
 * @param deps - The provider's dependencies, the queue, and the environment.
 * @returns The import, queued.
 * @throws ForbiddenError for anyone else; ConflictError `ai_off` with the provider at None, or `images_unsupported`
 *   for a photo when the model doesn't read images; ValidationFailedError `file_too_large` past 10 MB or
 *   `unsupported_file` for anything but a PDF, JPEG, PNG, WebP, or GIF.
 */
export async function startFileImport(
  db: Db,
  principal: Principal,
  upload: ReadableStream<Uint8Array> | null,
  deps: ImportDependencies = {},
): Promise<AiImport> {
  authorize(principal, "activities.write");
  await requireLlmClient(db, deps);
  return queueFileImport(db, principal, upload, null, deps);
}

/**
 * Receives a file for the AI to read and queues it as an import: checked by its first bytes, stored for the worker,
 * saved queued, and handed to the worker. The caller has authorized and checked that AI is on.
 *
 * Side effects: writes the file under `imports/`, an `ai_import` row and notice, and queues a run.
 *
 * @param db - The database client.
 * @param principal - Who starts it.
 * @param upload - The request's body: the file's bytes, read up to the limit.
 * @param budgetEntryId - The transaction a receipt is read for (startReceiptRead), or null for an import to review.
 * @param deps - The queue and the environment.
 * @returns The import, queued.
 * @throws ConflictError `images_unsupported` for a photo when the model doesn't read images; ValidationFailedError
 *   `file_too_large` past 10 MB or `unsupported_file` for anything but a PDF, JPEG, PNG, WebP, or GIF.
 */
export async function queueFileImport(
  db: Db,
  principal: Principal,
  upload: ReadableStream<Uint8Array> | null,
  budgetEntryId: string | null,
  deps: ImportDependencies = {},
): Promise<AiImport> {
  const { bytes, kind } = await receiveImportFile(upload);
  if (kind.inputType === "image") {
    const provider = await db.aiProvider.findUnique({
      where: { singleton: true },
      select: { vision: true },
    });
    if (provider?.vision !== true) {
      throw new ConflictError(
        "This AI model doesn't read images. An admin can choose one that does in Settings → AI.",
        "images_unsupported",
      );
    }
  }
  const id = uuidv7();
  const name = importFileName(id, kind);
  // The file first, then the row: a row never points at a file that isn't there, and a file left by a failed insert
  // is removed by the purge.
  await writeImportFile(name, bytes, deps.env);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.aiImport.create({
      data: {
        id,
        inputType: kind.inputType,
        input: name,
        startedByMemberId: principal.kind === "user" ? principal.memberId : null,
        budgetEntryId,
      },
    });
    await publishChange(tx, ["ai_import"], [created.id]);
    return created;
  });
  await (deps.queue ?? queueAiImport)({ importId: row.id });
  return toAiImport(row);
}

/**
 * Hands an import to the worker: after the transaction that saved it has committed, so the job finds it.
 *
 * @param job - The import.
 */
export async function queueAiImport(job: RunAiImportJob): Promise<void> {
  // Not retried: a run records its own failure, and one the worker dies in stays running until the purge.
  await sendJob(RUN_AI_IMPORT_QUEUE, job, { retryLimit: 0, expireInSeconds: 600 });
}

/**
 * Saves an email from the inbox as an import (EML-3, AI-2), queued, inside the transaction that logs the message; the
 * caller queues its run once that commits (queueAiImport). Nobody started it, so any adult or admin may review it.
 *
 * Side effects: an `ai_import` row and notice.
 *
 * @param tx - The inbox's transaction.
 * @param text - The email as the AI reads it: its subject and its text.
 * @returns The import's id.
 */
export async function createEmailImport(tx: Tx, text: string): Promise<string> {
  const row = await tx.aiImport.create({
    data: { inputType: "email", input: text.slice(0, MAX_INPUT), startedByMemberId: null },
    select: { id: true },
  });
  await publishChange(tx, ["ai_import"], [row.id]);
  return row.id;
}

/**
 * What extraction is told about the household: today, its zone, and the names of its active members, live lists, and
 * shown meal slots; and, for an import started by an adult while the budget is on, their budget's spending categories
 * (BUD-8), so a receipt's spending can be proposed.
 *
 * @param db - The database client.
 * @param memberId - Who started the import; null for one from the inbox, which proposes no spending.
 * @returns The context.
 */
async function contextOf(db: Db, memberId: string | null): Promise<ExtractionContext> {
  const [household, members, lists, slots, budget] = await Promise.all([
    db.household.findFirst({ select: { timezone: true, locale: true } }),
    db.member.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
    db.list.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    db.mealSlot.findMany({
      where: { visible: true },
      select: { id: true, name: true, kind: true },
    }),
    budgetContext(db, memberId),
  ]);
  const timeZone = household?.timezone ?? "UTC";
  return {
    today: householdDate(nowInstant(), timeZone),
    timeZone,
    members,
    lists,
    // A slot without a name of its own is called by its kind, as the app shows it in English.
    slots: slots.map((slot) => ({
      id: slot.id,
      name: slot.name ?? slot.kind.charAt(0).toUpperCase() + slot.kind.slice(1),
    })),
    ...(budget === null
      ? {}
      : { budget: { ...budget, monthFirst: monthFirst(household?.locale) } }),
  };
}

/**
 * A receipt's spending matched to the household's merchants as it's read (BUD-8, BUD-9, #1829): an alias names the
 * payee's merchant, whose proportions start the parts when the receipt gives none, or fill a category it didn't name.
 * A resemblance isn't enough here: the review names the merchant only when an alias does.
 *
 * @param db - The database.
 * @param memberId - Who started the import, whose split and view of the merchants count; null for the inbox's.
 * @param proposals - The proposals as extracted.
 * @returns The proposals, the spending matched.
 */
export async function withMerchants(
  db: Db,
  memberId: string | null,
  proposals: Proposals,
): Promise<Proposals> {
  if (memberId === null || proposals.spending.length === 0) return proposals;
  const match = await merchantMatcher(db, memberId);
  return {
    ...proposals,
    spending: proposals.spending.map((spent) => {
      const { filing } = match(spent.payee, null);
      if (filing?.how !== "alias") return spent;
      const proportions = filing.parts ?? [];
      if (spent.parts.length === 0 && proportions.length > 1) {
        const parts = proportionAmounts(spent.amount, proportions);
        return { ...spent, merchantId: filing.id, categoryId: parts[0]?.categoryId ?? null, parts };
      }
      return { ...spent, merchantId: filing.id, categoryId: spent.categoryId ?? filing.categoryId };
    }),
  };
}

/**
 * The importer's budget as extraction needs it: the spending categories still in use and the currency's minor digits.
 *
 * @param db - The database client.
 * @param memberId - Who started the import.
 * @returns It, or null while the budget is off, for an import from the inbox, or for someone who isn't an active
 *   adult or admin.
 */
async function budgetContext(
  db: Db,
  memberId: string | null,
): Promise<{ categories: { id: string; name: string }[]; digits: number } | null> {
  if (memberId === null) return null;
  const settings = await getHouseholdSettings(db);
  const adult = await db.member.count({
    where: { id: memberId, active: true, role: { in: ["admin", "adult"] } },
  });
  if (!settings.budget || adult === 0) return null;
  const categories = await db.budgetCategory.findMany({
    where: { kind: "expense", archivedAt: null },
    select: { id: true, name: true },
    orderBy: { sortOrder: "asc" },
  });
  const household = await db.household.findFirst({ select: { locale: true } });
  const currency = settings.budgetCurrency ?? currencyForLocale(household?.locale ?? "en");
  return { categories, digits: minorDigits(currency) };
}

/**
 * Whether a locale writes the month first in a short date, as en-US does (11/01/2026 is 1 November).
 *
 * @param locale - A BCP 47 tag, or nothing for English.
 * @returns True when its short date puts the month before the day.
 */
function monthFirst(locale: string | undefined): boolean {
  const parts = new Intl.DateTimeFormat(locale ?? "en").formatToParts(0);
  return parts.find((part) => part.type === "day" || part.type === "month")?.type === "month";
}

/**
 * Runs a queued import, in the worker: the material read into proposals, ready for review, or failed with why.
 *
 * Network calls: one or two completions to the provider (`extractProposals`). Side effects: the row's status,
 * proposals, and error, and an `ai_import` notice when it starts and when it ends.
 *
 * @param db - The database client.
 * @param importId - The import.
 * @param deps - The provider's dependencies.
 * @returns What became of it, or null when it wasn't queued (run already, or gone).
 */
export async function runAiImport(
  db: Db,
  importId: string,
  deps: RunDependencies = {},
): Promise<"ready" | "failed" | null> {
  const claimed = await db.$transaction(async (tx) => {
    const updated = await tx.aiImport.updateMany({
      where: { id: importId, status: "queued" },
      data: { status: "running" },
    });
    if (updated.count > 0) await publishChange(tx, ["ai_import"], [importId]);
    return updated.count;
  });
  if (claimed === 0) return null;
  const row = await db.aiImport.findUniqueOrThrow({ where: { id: importId } });
  const stored = storedFileOf(row);
  let result:
    { status: "ready"; proposals: object } | { status: "failed"; errorCode: AiImportError };
  // A receipt's spending keeps the file for applying (BUD-8), which moves it onto the transaction.
  let keepFile = false;
  // What the import keeps once read: a PDF's text, so its preview reads, and nothing of a photo.
  let { input } = row;
  const client = await storedLlmClient(db, deps);
  const material = await materialOf(row.inputType, stored, row.input, deps);
  if (client === null) {
    result = { status: "failed", errorCode: "ai_off" };
  } else if ("errorCode" in material) {
    result = { status: "failed", errorCode: material.errorCode };
  } else {
    if (row.inputType === "pdf") input = material.text;
    try {
      const proposals = await withMerchants(
        db,
        row.startedByMemberId,
        await extractProposals(client, material, await contextOf(db, row.startedByMemberId)),
      );
      result = { status: "ready", proposals: proposalsSchema.encode(proposals) };
      // A read for a transaction already there is never applied: its editor sends the file again to keep it (#2039).
      keepFile = proposals.spending.length > 0 && row.budgetEntryId === null;
    } catch (error) {
      if (error instanceof z.ZodError) {
        // An answer the wire schema still refuses (a value past its limits) is the model's, as a bad answer is;
        // thrown, it would leave the import running for good, since a run is never retried (#1338).
        result = { status: "failed", errorCode: "ai_bad_response" };
      } else if (error instanceof UnavailableError) {
        result = {
          status: "failed",
          errorCode: (error.code as AiImportError | undefined) ?? "ai_bad_response",
        };
      } else {
        throw error;
      }
    }
  }
  if (stored !== null && input === row.input) input = "";
  await db.$transaction(async (tx) => {
    await tx.aiImport.update({
      where: { id: importId },
      data:
        result.status === "ready"
          ? { status: "ready", proposals: result.proposals, input }
          : { status: "failed", errorCode: result.errorCode, input },
    });
    await publishChange(tx, ["ai_import"], [importId]);
  });
  // Read once: the file goes whatever became of the import, as a run is never retried, unless a receipt's spending
  // waits to be applied with it; the purge removes one never applied with its import (BUD-8).
  if (stored !== null && !keepFile) await removeImportFile(stored, deps.env);
  return result.status;
}

/**
 * What a run hands the model: an import's text, a PDF's text, or a photo.
 *
 * @param inputType - What the import reads.
 * @param stored - Its stored file's name, or null for text.
 * @param input - The import's text: what was pasted, or a forwarded email's subject and text.
 * @param deps - Where files are, and how a PDF is read.
 * @returns The material, or why it can't be read.
 */
async function materialOf(
  inputType: AiImportRow["inputType"],
  stored: string | null,
  input: string,
  deps: RunDependencies,
): Promise<
  | { readonly text: string; readonly images?: readonly LlmImage[] }
  | { readonly errorCode: AiImportError }
> {
  // A text or email import is its own text; it once sent the model nothing (#1338).
  if (stored === null) return { text: input };
  const bytes = await readImportFile(stored, deps.env);
  if (bytes === null) return { errorCode: "unreadable_file" };
  const mediaType = importImageType(stored);
  if (inputType === "image" && mediaType !== null) {
    return {
      text: "The schedule is in this photo.",
      images: [{ mediaType, data: Buffer.from(bytes).toString("base64") }],
    };
  }
  if (deps.readPdf === undefined) return { errorCode: "unreadable_file" };
  try {
    const text = (await deps.readPdf(bytes)).trim().slice(0, MAX_INPUT);
    // A scanned PDF has pictures of pages and no text, which Lantern can't read (no OCR, #838).
    return text === "" ? { errorCode: "unreadable_file" } : { text };
  } catch {
    return { errorCode: "unreadable_file" };
  }
}

/**
 * Whether an import holds budget data: spending read from a receipt (BUD-8), kept on the row until the purge, applied
 * or not.
 *
 * @param row - The import's proposals as stored.
 * @param row.proposals - Its stored proposals, null until it's read.
 * @returns True when its proposals list any spending.
 */
export function holdsSpending(row: { readonly proposals: unknown }): boolean {
  const spending = (row.proposals as { spending?: unknown } | null)?.spending;
  return Array.isArray(spending) && spending.length > 0;
}

/**
 * Whether someone may see an import at all.
 *
 * SECURITY: a receipt's spending is the importer's budget data, private to them (BUD-1), so an import holding any is
 * the importer's alone: never another adult's or an admin's, and never a display's, even with a PIN (`reader` is null
 * then, `budgetReader`). Others aren't told it exists (#1758). A receipt read for a transaction already there is its
 * starter's alone whatever it found, since the receipt is their budget data even when the AI read no spending from it
 * (#2039). Every other import stays every adult's to review, as forwarded emails' always were
 * (docs/decisions/825-m8-permissions.md).
 *
 * @param row - The import.
 * @param row.proposals - Its stored proposals.
 * @param row.startedByMemberId - Who started it; null for a forwarded email.
 * @param row.budgetEntryId - The transaction a receipt was read for, or null.
 * @param reader - Who may see budget data a person made: `budgetReader`'s answer.
 * @returns True when they may.
 */
export function mayReadImport(
  row: {
    readonly proposals: unknown;
    readonly startedByMemberId: string | null;
    readonly budgetEntryId: string | null;
  },
  reader: string | null,
): boolean {
  const personal = holdsSpending(row) || row.budgetEntryId !== null;
  return !personal || (reader !== null && reader === row.startedByMemberId);
}

/**
 * The imports, newest first, for the review screen's list: another adult's receipt imports left out, and receipts read
 * for transactions already there.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`activities.write`).
 * @returns The newest 50 they may see.
 * @throws ForbiddenError for anyone else.
 */
export async function listAiImports(db: Db, principal: Principal): Promise<AiImportsResponse> {
  authorize(principal, "activities.write");
  const reader = await budgetReader(db, principal);
  const shown: AiImportRow[] = [];
  // NOTE: whether an import holds spending is in its JSON, so the receipts left out are filtered here, a page at a
  // time, until 50 are shown or there are no more.
  for (let skip = 0; shown.length < PAGE; skip += PAGE) {
    const rows = await db.aiImport.findMany({
      // A receipt read for a transaction already there is its editor's, never an import to review (#2039).
      where: { budgetEntryId: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: PAGE,
    });
    shown.push(...rows.filter((row) => mayReadImport(row, reader)));
    if (rows.length < PAGE) break;
  }
  return { imports: shown.slice(0, PAGE).map(toAiImport) };
}

/**
 * One import, for its review.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`activities.write`); a receipt import only its importer (`mayReadImport`).
 * @param id - The import.
 * @returns It.
 * @throws ForbiddenError for anyone else; NotFoundError for an unknown or purged one, and for another adult's receipt
 *   import, so a probe can't tell it exists.
 */
export async function getAiImport(db: Db, principal: Principal, id: string): Promise<AiImport> {
  authorize(principal, "activities.write");
  const row = await db.aiImport.findUnique({ where: { id } });
  if (row === null || !mayReadImport(row, await budgetReader(db, principal))) {
    throw new NotFoundError("That import isn't here any more.");
  }
  return toAiImport(row);
}
