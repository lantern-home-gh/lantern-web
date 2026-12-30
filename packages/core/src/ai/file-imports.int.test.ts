// file-imports.int.test.ts: AI imports of PDFs and photos against a real Postgres: what the upload refuses, the file
// kept for the worker, the run reading a PDF's text or sending a photo, and the file gone once read.

// The provider is answered by a fake fetch with a recorded answer (fixtures/README.md); the PDF reader is a fake too,
// as pdf.js lives in the worker (its own test reads a real PDF).

import { mkdtemp, readdir, utimes, writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ConflictError, ForbiddenError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { purgeDeleted } from "../purge/purge";
import { IMPORT_FILE_LIMIT } from "./files";
import {
  getAiImport,
  runAiImport,
  startAiImport,
  startFileImport,
  type RunAiImportJob,
} from "./imports";

const db = getDb();
const NEWSLETTER = readFileSync(new URL("fixtures/newsletter.txt", import.meta.url), "utf8");
const ANSWER = readFileSync(new URL("fixtures/openai-newsletter.json", import.meta.url), "utf8");
const PDF = new TextEncoder().encode("%PDF-1.7\n% a schedule\n");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

let adult: Principal = { kind: "anonymous" };
let child: Principal = { kind: "anonymous" };
let env: Record<string, string> = {};
const queued: RunAiImportJob[] = [];
/** What the fake provider was sent. */
const sent: { messages: { content: unknown }[] }[] = [];

const fakeFetch: typeof fetch = (_input, init) => {
  sent.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}") as (typeof sent)[number]);
  return Promise.resolve(
    new Response(ANSWER, { status: 200, headers: { "content-type": "application/json" } }),
  );
};
const upload = (bytes: Uint8Array) => new Response(bytes).body;
const startDeps = () => ({
  fetch: fakeFetch,
  env,
  queue: (job: RunAiImportJob) => {
    queued.push(job);
    return Promise.resolve();
  },
});

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  const maya = await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } });
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
  child = { kind: "user", userId: "user-maya", memberId: maya.id, role: "child" };
});

beforeEach(async () => {
  env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-imports-")) };
  await db.aiImport.deleteMany();
  await db.aiProvider.deleteMany();
  await db.aiProvider.create({
    data: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", vision: false },
  });
  queued.length = 0;
  sent.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("startFileImport", () => {
  it("AI-2: is for adults and admins, and refuses with AI off, saving nothing", async () => {
    await expect(startFileImport(db, child, upload(PDF), startDeps())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await db.aiProvider.deleteMany();
    await expect(startFileImport(db, adult, upload(PDF), startDeps())).rejects.toMatchObject({
      code: "ai_off",
    });
    expect(await db.aiImport.count()).toBe(0);
  });

  it("AI-2: refuses a file past 10 MB and one that isn't a PDF or a photo, keeping no file", async () => {
    const big = new Uint8Array(IMPORT_FILE_LIMIT + 1);
    big.set(PDF);
    await expect(startFileImport(db, adult, upload(big), startDeps())).rejects.toMatchObject({
      code: "file_too_large",
    });
    const word = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const refused = startFileImport(db, adult, upload(word), startDeps());
    await expect(refused).rejects.toBeInstanceOf(ValidationFailedError);
    await expect(startFileImport(db, adult, upload(word), startDeps())).rejects.toMatchObject({
      code: "unsupported_file",
    });
    expect(await readdir(path.join(env.APP_DATA_DIR ?? "", "imports")).catch(() => [])).toEqual([]);
  });

  // Lantern has no OCR of its own, so a photo needs a model that reads images (docs/decisions/838-photos-need-vision.md).
  it("AI-2: refuses a photo while the model doesn't read images", async () => {
    const refused = startFileImport(db, adult, upload(JPEG), startDeps());
    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    await expect(startFileImport(db, adult, upload(JPEG), startDeps())).rejects.toMatchObject({
      code: "images_unsupported",
    });
  });

  it("AI-2: keeps a PDF for the worker, queued, with no preview until it is read", async () => {
    const started = await startFileImport(db, adult, upload(PDF), startDeps());
    expect(started).toMatchObject({ inputType: "pdf", status: "queued", preview: "" });
    expect(queued).toEqual([{ importId: started.id }]);
    expect(await readdir(path.join(env.APP_DATA_DIR ?? "", "imports"))).toEqual([
      `${started.id}.pdf`,
    ]);
  });
});

describe("runAiImport with a file", () => {
  it("AI-2: reads a PDF's text into proposals, keeps the text as its preview, and removes the file", async () => {
    const started = await startFileImport(db, adult, upload(PDF), startDeps());
    const read: Uint8Array[] = [];
    const outcome = await runAiImport(db, started.id, {
      fetch: fakeFetch,
      env,
      readPdf: (bytes) => {
        read.push(bytes);
        return Promise.resolve(NEWSLETTER);
      },
    });
    expect(outcome).toBe("ready");
    expect(read[0]).toEqual(PDF);
    expect(JSON.stringify(sent[0])).toContain("Natural History Museum");
    const done = await getAiImport(db, adult, started.id);
    expect(done.preview).toBe(NEWSLETTER.slice(0, 200));
    expect(await readdir(path.join(env.APP_DATA_DIR ?? "", "imports"))).toEqual([]);
  });

  // A scanned PDF has pictures of pages and no text: it fails as unreadable rather than asking the model about nothing.
  it("AI-2: fails a PDF with no text as unreadable, asking the provider nothing", async () => {
    const started = await startFileImport(db, adult, upload(PDF), startDeps());
    const outcome = await runAiImport(db, started.id, {
      fetch: fakeFetch,
      env,
      readPdf: () => Promise.resolve("  \n "),
    });
    expect(outcome).toBe("failed");
    expect(await getAiImport(db, adult, started.id)).toMatchObject({
      errorCode: "unreadable_file",
    });
    expect(sent).toEqual([]);
  });

  it("AI-2: sends a photo to a model that reads images, and keeps nothing of it", async () => {
    await db.aiProvider.updateMany({ data: { vision: true } });
    const started = await startFileImport(db, adult, upload(JPEG), startDeps());
    expect(await runAiImport(db, started.id, { fetch: fakeFetch, env })).toBe("ready");
    const content = JSON.stringify(sent[0]?.messages.at(-1)?.content);
    expect(content).toContain(`data:image/jpeg;base64,${Buffer.from(JPEG).toString("base64")}`);
    expect((await getAiImport(db, adult, started.id)).preview).toBe("");
    expect(await readdir(path.join(env.APP_DATA_DIR ?? "", "imports"))).toEqual([]);
  });
});

describe("the purge", () => {
  // A run removes its own file; one left by a run that died, or an upload whose row was never saved, goes a day on.
  it("AI-2: removes import files a day old that no queued import waits on", async () => {
    const waiting = await startFileImport(db, adult, upload(PDF), startDeps());
    const root = path.join(env.APP_DATA_DIR ?? "", "imports");
    await mkdir(root, { recursive: true });
    const stray = "0192f0c4-7a1e-7c3d-8f2a-1b2c3d4e5f60.pdf";
    await writeFile(path.join(root, stray), PDF);
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    await utimes(path.join(root, stray), twoDaysAgo, twoDaysAgo);
    await utimes(path.join(root, `${waiting.id}.pdf`), twoDaysAgo, twoDaysAgo);
    const counts = await purgeDeleted(db, { now: Temporal.Now.instant(), env });
    expect(counts.importFiles).toBe(1);
    expect(await readdir(root)).toEqual([`${waiting.id}.pdf`]);
  });
});

describe("BUD-8: a receipt's file", () => {
  it("is kept after the run while its spending waits to be applied, and the purge leaves it", async () => {
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "USD" } } });
    await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } });
    const receipt = readFileSync(new URL("fixtures/openai-receipt.json", import.meta.url), "utf8");
    const started = await startFileImport(db, adult, upload(PDF), startDeps());
    const outcome = await runAiImport(db, started.id, {
      fetch: () =>
        Promise.resolve(new Response(receipt, { headers: { "content-type": "application/json" } })),
      env,
      readPdf: () => Promise.resolve("SPRINGFIELD #482 ... TOTAL 67.94"),
    });
    expect(outcome).toBe("ready");
    const imports = path.join(env.APP_DATA_DIR ?? "", "imports");
    expect(await readdir(imports)).toEqual([`${started.id}.pdf`]);
    // Two days on, a file a ready import keeps for its spending is still there; it goes with the import.
    await purgeDeleted(db, { now: Temporal.Now.instant().add({ hours: 48 }), env });
    expect(await readdir(imports)).toEqual([`${started.id}.pdf`]);
  });
});

describe("pasted text shaped like a stored file's name", () => {
  // Issue #2113: the worker opened whatever file the pasted text named, so an adult read another adult's private
  // receipt through their own import, and the file was deleted when no spending was found.
  it.each(["pdf", "jpg"])(
    "AI-2: is read as text, leaving another import's .%s where it is",
    async (extension) => {
      await db.aiProvider.updateMany({ data: { vision: true } });
      const theirs = await startFileImport(
        db,
        adult,
        upload(extension === "pdf" ? PDF : JPEG),
        startDeps(),
      );
      const name = `${theirs.id}.${extension}`;
      const pasted = await startAiImport(db, adult, name, startDeps());
      expect(pasted.preview).toBe(name);

      const outcome = await runAiImport(db, pasted.id, {
        fetch: fakeFetch,
        env,
        readPdf: () => Promise.reject(new Error("The other import's file was opened.")),
      });

      expect(outcome).toBe("ready");
      // The model was asked about the pasted words alone, with no picture.
      const [request] = sent;
      expect(JSON.stringify(request?.messages)).toContain(name);
      expect(JSON.stringify(request?.messages)).not.toContain("image_url");
      expect(await readdir(path.join(env.APP_DATA_DIR ?? "", "imports"))).toEqual([name]);
    },
  );
});
