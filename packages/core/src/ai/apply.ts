// apply.ts: applying an AI import after review: only the proposals the reviewer chose, as edited, written through
// the app's own writers, each checked against its own permission.

// The writers each run their own transaction (events serializable, list items under the list's lock), so applying
// can't be one transaction. It's exactly-once instead: each proposal's id is derived from the import and its index in
// the import's proposals, and a repeated id finds the record an earlier attempt made (an event's writer refuses it as
// `exists`, which counts as written). An apply that fails part way and is tried again writes only what's missing,
// however the reviewer edited in between (docs/decisions/835-apply-once.md).

import { createHash } from "node:crypto";
import type * as z from "zod";
import {
  appliedParts,
  newBudgetEntrySchema,
  newEventSchema,
  newListItemSchema,
  newMealEntrySchema,
  Temporal,
  type AiApplyBody,
  type AiApplyResponse,
  type EventProposal,
  type PermissionAction,
} from "@app/shared";
import { recordAudit } from "../audit";
import { budgetMember, budgetReader } from "../budget/access";
import { createBudgetEntry } from "../budget/entries";
import { merchantMatcher } from "../budget/merchants";
import { findImportFile, keepReceipt } from "../budget/receipts";
import { createEvent } from "../calendar/events";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { createListItem } from "../lists/items";
import { createMealEntry } from "../meals/plan";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { removeImportFile } from "./files";
import { mayReadImport, toAiImport } from "./imports";

/** How long an event with a start and no end lasts. */
const DEFAULT_LENGTH = { hours: 1 } as const;

/**
 * The id a proposal's record gets: the same for the same import, kind, and index, so a retried apply finds what it
 * made. A UUID of version 8 (RFC 9562, custom), from SHA-256.
 *
 * @param importId - The import.
 * @param kind - The kind of record.
 * @param index - The proposal's place among the import's proposals of that kind.
 * @param part - A receipt's part (#1774); the first, 0, has the id a receipt in one category always had, so a retry
 *   across the change still finds it.
 * @returns The id.
 */
export function proposalId(
  importId: string,
  kind: "event" | "list_item" | "meal" | "spending",
  index: number,
  part = 0,
): string {
  const name = `${importId}/${kind}/${String(index)}`;
  const hex = createHash("sha256")
    .update(part === 0 ? name : `${name}/${String(part)}`)
    .digest("hex")
    .slice(0, 32);
  // The variant's two high bits are 10 (RFC 9562, 4.1), so the 17th digit is one of 8, 9, a, or b.
  const variant = "89ab".charAt(Number.parseInt(hex.charAt(16), 16) % 4);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * When a proposed event happens, on the household's clock: all day from its date through its end date, or from its
 * start time to its end time (an hour, without one or with one before the start).
 *
 * @param event - The proposal.
 * @param zone - The household's zone.
 * @returns The event's `when`, in the wire's form.
 */
function whenOf(event: EventProposal, zone: string): unknown {
  const lastDay =
    event.endDate !== null && Temporal.PlainDate.compare(event.endDate, event.date) > 0
      ? event.endDate
      : event.date;
  if (event.startTime === null) {
    return {
      allDay: true,
      startDate: event.date.toString(),
      endDate: lastDay.add({ days: 1 }).toString(),
    };
  }
  const at = (day: Temporal.PlainDate, time: string) =>
    day.toPlainDateTime(Temporal.PlainTime.from(time)).toZonedDateTime(zone).toInstant();
  const start = at(event.date, event.startTime);
  const end = event.endTime === null ? null : at(lastDay, event.endTime);
  const finish =
    end !== null && Temporal.Instant.compare(end, start) > 0 ? end : start.add(DEFAULT_LENGTH);
  return { allDay: false, start: start.toString(), end: finish.toString(), tzid: zone };
}

/**
 * Each receipt's merchant as it's applied (BUD-9, #1829): the one its proposal named while that merchant is still live,
 * else the merchant an alias matches the payee to now, else none.
 *
 * @param db - The database.
 * @param principal - Who applies the import.
 * @param spending - The spending applied.
 * @returns A function giving one spending's merchant, or null.
 */
async function spendingMerchants(
  db: Db,
  principal: Principal,
  spending: AiApplyBody["spending"],
): Promise<(spent: AiApplyBody["spending"][number]) => string | null> {
  if (spending.length === 0 || principal.kind !== "user" || principal.memberId === null) {
    return () => null;
  }
  const live = new Set(
    (await db.budgetMerchant.findMany({ where: { archivedAt: null }, select: { id: true } })).map(
      (row) => row.id,
    ),
  );
  const match = await merchantMatcher(db, principal.memberId);
  return (spent) => {
    if (spent.merchantId != null && live.has(spent.merchantId)) return spent.merchantId;
    const { filing } = match(spent.payee, null);
    return filing?.how === "alias" ? filing.id : null;
  };
}

/**
 * Applies the proposals the reviewer chose (AI-4). Nothing an import proposes is written without this call.
 *
 * Side effects: what the writers write (events, list items, meal entries, receipt transactions, and their notices); a
 * receipt's file copied under `receipts/` for each spending applied, and the import's own copy removed (BUD-8); the
 * import's status set to `applied`, audited as `ai.apply` with the counts, and an `ai_import` notice.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`activities.write`), who must also be allowed each kind they apply: events
 *   (`events.write`), list items (`lists.write`), meals (`activities.write`), and spending (the budget's
 *   `budget.manage`, while it's on, from their own import only); an import holding spending is its importer's alone.
 * @param id - The import.
 * @param chosen - The proposals chosen, as edited, each with its index.
 * @param env - The environment, for the import's file and the receipts' (APP_DATA_DIR); the process's by default.
 * @returns The import, applied, and how many of each were written.
 * @throws ForbiddenError for a principal not allowed a kind it applies, and ConflictError `budget_off` for spending
 *   while the budget is off, before anything is written; NotFoundError for
 *   an unknown import, another adult's receipt import, and spending chosen from an import that isn't the caller's;
 *   ConflictError `not_ready` for one not read yet or failed, `already_applied` for one applied, and `entry_read` for a
 *   receipt read for a transaction already there;
 *   ValidationFailedError `invalid_proposal`, naming the kind and its number, for a proposal its writer's schema
 *   refuses, before anything is written; a writer's own ValidationFailedError for a proposal it refuses past its schema
 *   (an RRULE it can't read, say), after what came before it was written, which a retry keeps.
 */
export async function applyAiImport(
  db: Db,
  principal: Principal,
  id: string,
  chosen: AiApplyBody,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<AiApplyResponse> {
  authorize(principal, "activities.write");
  const needed: [PermissionAction, number][] = [
    ["events.write", chosen.events.length],
    ["lists.write", chosen.listItems.length],
    ["activities.write", chosen.meals.length],
  ];
  for (const [action, count] of needed) if (count > 0) authorize(principal, action);
  if (chosen.spending.length > 0) await budgetMember(db, principal);
  const row = await db.aiImport.findUnique({ where: { id } });
  // SECURITY: a receipt import is its importer's alone (BUD-1, #1758): another adult can neither take its spending into
  // their budget, using up the importer's, nor apply the rest of it, and is told it isn't there, as a read tells them.
  // Spending is applied only from one's own import.
  const reader = row === null ? null : await budgetReader(db, principal);
  if (
    row === null ||
    !mayReadImport(row, reader) ||
    (chosen.spending.length > 0 && reader !== row.startedByMemberId)
  ) {
    throw new NotFoundError("That import isn't here any more.");
  }
  if (row.budgetEntryId !== null) {
    // A receipt read for a transaction already there is offered in its editor; applied, it would add a second one.
    throw new ConflictError("This receipt was read for a transaction already there.", "entry_read");
  }
  if (row.status === "applied") {
    throw new ConflictError("This import was applied already.", "already_applied");
  }
  if (row.status !== "ready") {
    throw new ConflictError("This import isn't ready to apply.", "not_ready");
  }
  const household = await db.household.findFirst({ select: { timezone: true } });
  const zone = household?.timezone ?? "UTC";

  // Every body is built and checked before anything is written: a proposal its writer refuses (a title of spaces, say)
  // threw part way, after earlier ones were written, and a schema's refusal inside the handler answered a bare 500
  // (#1365).
  const checked = <T>(schema: z.ZodType<T>, kind: string, index: number, body: unknown): T => {
    const result = schema.safeParse(body);
    if (!result.success) {
      throw new ValidationFailedError(
        `The ${kind} ${String(index + 1)} can't be added as it is: ${result.error.issues[0]?.message ?? ""}`,
        "invalid_proposal",
      );
    }
    return result.data;
  };
  const events = chosen.events.map((event) =>
    checked(newEventSchema, "event", event.index, {
      id: proposalId(id, "event", event.index),
      title: event.title,
      description: event.notes,
      location: event.location,
      when: whenOf(event, zone),
      rrule: event.rrule,
      // None named: the calendar's defaults and the household's rules decide, as for an event added by hand.
      ...(event.memberIds.length > 0 ? { memberIds: event.memberIds } : {}),
    }),
  );
  const items = chosen.listItems.map((item) => ({
    listId: item.listId,
    body: checked(newListItemSchema, "list item", item.index, {
      id: proposalId(id, "list_item", item.index),
      text: item.text,
    }),
  }));
  const meals = chosen.meals.map((meal) =>
    checked(newMealEntrySchema, "meal", meal.index, {
      id: proposalId(id, "meal", meal.index),
      date: meal.date.toString(),
      slotId: meal.slotId,
      freeText: meal.text,
    }),
  );
  // A receipt's total is spending, so it's positive in its category's direction, as a typed one is (#1601). A receipt
  // split across categories is one transaction with a part per category (BUD-9, #1828; until then #1774 made a
  // transaction per part), each part with its own split. Its id is the one a one-category receipt always had, so a
  // retry across the change still finds it.
  // Each receipt's merchant (#1829): the one its review kept, if it's still live, else whatever an alias matches now.
  const merchantFor = await spendingMerchants(db, principal, chosen.spending);
  const spending = chosen.spending.map((spent) =>
    checked(newBudgetEntrySchema, "spending", spent.index, {
      id: proposalId(id, "spending", spent.index, 0),
      date: spent.date.toString(),
      amount: spent.amount,
      payee: spent.payee,
      merchantId: merchantFor(spent),
      note: null,
      parts: appliedParts(spent).map((part) => ({
        categoryId: part.categoryId,
        amount: part.amount,
        ...(part.split === undefined ? {} : { split: part.split }),
      })),
    }),
  );

  // A record an earlier attempt wrote answers `exists` from every writer once it has moved or gone since (an item on
  // another list, a deleted meal), and from createEvent always: written already, so this attempt goes on to the rest.
  for (const body of events) await unlessWritten(createEvent(db, principal, body));
  for (const { listId, body } of items) {
    await unlessWritten(createListItem(db, principal, listId, body));
  }
  for (const body of meals) await unlessWritten(createMealEntry(db, principal, body));
  // The receipt is copied before its transaction is written, so a transaction never names a file that isn't there; a
  // retry finds the transaction an earlier attempt made and copies the same file over itself.
  const file = await findImportFile(id, env);
  for (const body of spending) {
    const receiptFile =
      file === null || body.id === undefined ? null : await keepReceipt(file, body.id, env);
    await unlessWritten(createBudgetEntry(db, principal, body, { source: "receipt", receiptFile }));
  }
  if (file !== null) await removeImportFile(file, env);

  const created = {
    events: chosen.events.length,
    listItems: chosen.listItems.length,
    meals: chosen.meals.length,
    spending: spending.length,
  };
  const applied = await db.$transaction(async (tx) => {
    const updated = await tx.aiImport.update({ where: { id }, data: { status: "applied" } });
    await recordAudit(tx, {
      principal,
      action: "ai.apply",
      entity: "ai_import",
      entityId: id,
      diff: created,
    });
    await publishChange(tx, ["ai_import"], [id]);
    return updated;
  });
  return { import: toAiImport(applied), created };
}

/**
 * Waits for a write, treating a record its id already names as written.
 *
 * @param write - The writer's promise.
 * @throws Whatever the writer throws but ConflictError `exists`.
 */
async function unlessWritten(write: Promise<unknown>): Promise<void> {
  try {
    await write;
  } catch (error) {
    if (!(error instanceof ConflictError && error.code === "exists")) throw error;
  }
}
