// receipt-reads.int.test.ts: a receipt read by the AI for a transaction already there, against a real Postgres: only
// the payer starts one, it's read as an import is, and it stays out of the imports to review and can't be applied.

// The provider is answered by a fake fetch with a recorded receipt (ai/fixtures/README.md), and the PDF reader is a fake,
// as pdf.js lives in the worker.

import { readFileSync } from "node:fs";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyAiImport } from "../ai/apply";
import { getAiImport, listAiImports, runAiImport, type RunAiImportJob } from "../ai/imports";
import { getDb } from "../db";
import { ForbiddenError, NotFoundError } from "../errors";
import type { Principal } from "../principal";
import { startReceiptRead } from "./receipt-reads";
import { addTestEntry } from "./test-support";

const db = getDb();
const RECEIPT = readFileSync(
  new URL("../ai/fixtures/openai-receipt.json", import.meta.url),
  "utf8",
);
const PDF = new TextEncoder().encode("%PDF-1.7\n% a receipt\n");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

let sam: Principal = { kind: "anonymous" };
let kim: Principal = { kind: "anonymous" };
let maya: Principal = { kind: "anonymous" };
/** Sam's own transaction, typed in. */
let own = "";
/** Sam's payment split with Kim, who didn't pay it. */
let split = "";
let env: Record<string, string> = {};
const queued: RunAiImportJob[] = [];

const upload = (bytes: Uint8Array) => new Response(bytes).body;
const deps = () => ({
  env,
  queue: (job: RunAiImportJob) => {
    queued.push(job);
    return Promise.resolve();
  },
});

beforeAll(async () => {
  await db.household.create({
    data: {
      name: "Rivera",
      timezone: "America/New_York",
      settings: { budget: true, budgetCurrency: "USD" },
    },
  });
  const ids = {
    sam: (await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } })).id,
    kim: (await db.member.create({ data: { name: "Kim", color: "sky", role: "adult" } })).id,
    maya: (await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } })).id,
  };
  sam = { kind: "user", userId: "user-sam", memberId: ids.sam, role: "adult" };
  kim = { kind: "user", userId: "user-kim", memberId: ids.kim, role: "adult" };
  maya = { kind: "user", userId: "user-maya", memberId: ids.maya, role: "child" };
  const groceries = (
    await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })
  ).id;
  const entry = { date: new Date("2031-03-02T00:00:00Z"), payee: "SPRINGFIELD #482" };
  own = (
    await addTestEntry(db, { ...entry, amount: 6_794, paidByMemberId: ids.sam }, [
      { memberId: ids.sam, categoryId: groceries, amount: 6_794, addedByMemberId: ids.sam },
    ])
  ).id;
  split = (
    await addTestEntry(db, { ...entry, amount: 2_000, paidByMemberId: ids.sam }, [
      { memberId: ids.sam, categoryId: groceries, amount: 1_000, addedByMemberId: ids.sam },
      { memberId: ids.kim, categoryId: groceries, amount: 1_000, addedByMemberId: ids.sam },
    ])
  ).id;
});

beforeEach(async () => {
  env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-receipt-reads-")) };
  await db.aiImport.deleteMany();
  await db.aiProvider.deleteMany();
  await db.aiProvider.create({
    data: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", vision: false },
  });
  queued.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("startReceiptRead", () => {
  it("BUD-8: reads the payer's receipt for their transaction, kept apart from the imports to review (#2039)", async () => {
    const started = await startReceiptRead(db, sam, own, upload(PDF), deps());
    expect(started.status).toBe("queued");
    expect(queued).toEqual([{ importId: started.id }]);
    const row = await db.aiImport.findUniqueOrThrow({ where: { id: started.id } });
    expect(row.budgetEntryId).toBe(own);

    const outcome = await runAiImport(db, started.id, {
      fetch: () =>
        Promise.resolve(new Response(RECEIPT, { headers: { "content-type": "application/json" } })),
      env,
      readPdf: () => Promise.resolve("SPRINGFIELD #482 ... TOTAL 67.94"),
    });
    expect(outcome).toBe("ready");
    const read = await getAiImport(db, sam, started.id);
    expect(read.proposals?.spending).toHaveLength(1);
    // Never applied, so its file goes with the run: Save sends the receipt again to keep it.
    expect(await readdir(path.join(env.APP_DATA_DIR ?? "", "imports"))).toEqual([]);

    expect((await listAiImports(db, sam)).imports).toEqual([]);
    await expect(
      applyAiImport(
        db,
        sam,
        started.id,
        { events: [], listItems: [], meals: [], spending: [] },
        env,
      ),
    ).rejects.toMatchObject({ code: "entry_read" });
  });

  it("BUD-8: is the starter's alone, even with no spending read from it", async () => {
    const started = await startReceiptRead(db, sam, own, upload(PDF), deps());
    await db.aiImport.update({
      where: { id: started.id },
      data: {
        status: "ready",
        proposals: { events: [], listItems: [], meals: [], spending: [] },
      },
    });
    await expect(getAiImport(db, kim, started.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listAiImports(db, kim)).imports).toEqual([]);
  });

  it("BUD-8: refuses anyone but the payer, with AI off, and a photo the model can't read, saving nothing", async () => {
    await expect(startReceiptRead(db, maya, own, upload(PDF), deps())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(startReceiptRead(db, kim, split, upload(PDF), deps())).rejects.toMatchObject({
      code: "payer_only",
    });
    await expect(startReceiptRead(db, kim, own, upload(PDF), deps())).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(startReceiptRead(db, sam, own, upload(JPEG), deps())).rejects.toMatchObject({
      code: "images_unsupported",
    });
    await db.aiProvider.deleteMany();
    await expect(startReceiptRead(db, sam, own, upload(PDF), deps())).rejects.toMatchObject({
      code: "ai_off",
    });
    expect(await db.aiImport.count()).toBe(0);
    expect(queued).toEqual([]);
  });
});
