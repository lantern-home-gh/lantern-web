// import-reports.int.test.ts: reports of how someone corrected an import, against a fake intake: a person's, sent once
// on asking, and the household's, queued after a corrected save while Help improve recipe import is on.

// What a report holds (what was read beside what was saved, the caption, the counts, who sent it), the refusals
// (nothing to report, reported already, off, the hour's limit, the intake's answers), and the setting's off switch.

import type { ImportReport } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import type { Principal } from "../principal";
import { keepImportRead } from "./import-reads";
import { sendHouseholdReport, sendImportReport } from "./import-reports";
import { createRecipe, updateRecipe } from "./recipes";

const queued = vi.hoisted(() => [] as { queue: string; data: object }[]);
vi.mock("../jobs/queue", () => ({
  sendJob: (queue: string, data: object) => {
    queued.push({ queue, data });
    return Promise.resolve("job");
  },
}));

const db = getDb();
const INTAKE = "https://intake.example/api/import-reports";
let sam: Principal = { kind: "anonymous" };
let maya: Principal = { kind: "anonymous" };

/**
 * A fake intake that records each report and answers with the status given.
 *
 * @param status - Its answer.
 * @returns The reports it got, and its fetch.
 */
function intake(status: number) {
  const reports: ImportReport[] = [];
  const fetcher = ((_url: string, init?: RequestInit) => {
    reports.push(JSON.parse(init?.body as string) as ImportReport);
    return Promise.resolve(new Response(null, { status }));
  }) as typeof fetch;
  return { reports, fetcher };
}

/**
 * An imported recipe whose title the import read wrong, with what it read kept and its first save made.
 *
 * @param link - Its link.
 * @param change - What the save changes.
 * @returns The recipe's id and what was read's.
 */
async function corrected(link: string, change = { title: "Lemon Caper Cod" }) {
  const recipe = await createRecipe(db, sam, {
    title: "15 Minute Lemon Caper Cod",
    sourceUrl: link,
    ingredientLines: ["2 cod fillets"],
    steps: [{ text: "Sear the cod." }],
  });
  await keepImportRead(db, {
    link: recipe.sourceUrl ?? link,
    importer: "user:user-sam",
    outcome: "imported",
    recipeId: recipe.id,
    caption: "15 Minute Lemon Caper Cod\n2 cod fillets\nSear the cod.",
    read: {
      title: "15 Minute Lemon Caper Cod",
      ingredientLines: ["2 cod fillets"],
      steps: ["Sear the cod."],
      servings: null,
      photo: true,
    },
  });
  await updateRecipe(db, sam, recipe.id, change);
  const read = await db.recipeImportRead.findFirstOrThrow({ where: { recipeId: recipe.id } });
  return { id: recipe.id, readId: read.id };
}

const options = (fetcher: typeof fetch) => ({
  version: "1.0.0-test",
  url: INTAKE,
  fetch: fetcher,
  limiter: new AttemptLimiter(10, 3600),
});

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const samRow = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  const mayaRow = await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } });
  sam = { kind: "user", userId: "user-sam", memberId: samRow.id, role: "adult" };
  maya = { kind: "user", userId: "user-maya", memberId: mayaRow.id, role: "child" };
});

beforeEach(async () => {
  queued.length = 0;
  await db.household.updateMany({ data: { settings: {} } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("sendImportReport", () => {
  it("FB-5: sends what was read beside what was saved, the caption, the counts, and the note, once", async () => {
    const { id } = await corrected("https://www.instagram.com/reel/sent/");
    const { reports, fetcher } = intake(201);
    await sendImportReport(
      db,
      sam,
      { recipeId: id, note: "The title had the time in it." },
      options(fetcher),
    );
    expect(reports).toEqual([
      {
        version: "1.0.0-test",
        link: "https://www.instagram.com/reel/sent/",
        site: "instagram",
        outcome: "imported",
        sentBy: "person",
        caption: "15 Minute Lemon Caper Cod\n2 cod fillets\nSear the cod.",
        read: {
          title: "15 Minute Lemon Caper Cod",
          ingredientLines: ["2 cod fillets"],
          steps: ["Sear the cod."],
          cut: false,
          servings: null,
          photo: true,
        },
        saved: {
          title: "Lemon Caper Cod",
          ingredientLines: ["2 cod fillets"],
          steps: ["Sear the cod."],
          cut: false,
        },
        counts: {
          titleChanged: true,
          ingredientsAdded: 0,
          ingredientsRemoved: 0,
          stepsAdded: 0,
          stepsRemoved: 0,
          movedToSteps: 0,
          movedToIngredients: 0,
        },
        note: "The title had the time in it.",
      },
    ]);
    await expect(
      sendImportReport(db, sam, { recipeId: id }, options(fetcher)),
    ).rejects.toMatchObject({
      code: "already_reported",
    });
    expect(reports).toHaveLength(1);
  });

  it("FB-5: refuses a recipe with nothing to report, a child, an install that sends none, and words the intake's answers", async () => {
    const { reports, fetcher } = intake(201);
    const unchanged = await createRecipe(db, sam, { title: "Toast" });
    await expect(
      sendImportReport(db, sam, { recipeId: unchanged.id }, options(fetcher)),
    ).rejects.toMatchObject({ kind: "conflict", code: "nothing_to_report" });
    const { id } = await corrected("https://www.instagram.com/reel/refused/");
    await expect(
      sendImportReport(db, maya, { recipeId: id }, options(fetcher)),
    ).rejects.toMatchObject({
      kind: "forbidden",
    });
    await expect(
      sendImportReport(db, sam, { recipeId: id }, { ...options(fetcher), url: null }),
    ).rejects.toMatchObject({ code: "import_reports_off" });
    expect(reports).toEqual([]);

    await expect(
      sendImportReport(db, sam, { recipeId: id }, options(intake(429).fetcher)),
    ).rejects.toMatchObject({ kind: "validation_failed", code: "too_many_reports" });
    await expect(
      sendImportReport(db, sam, { recipeId: id }, options(intake(503).fetcher)),
    ).rejects.toMatchObject({ kind: "unavailable", code: "report_not_sent" });
    // Neither counted as sent: it can still go.
    await sendImportReport(db, sam, { recipeId: id }, options(fetcher));
    expect(reports).toHaveLength(1);
  });
});

describe("the household's reports", () => {
  it("FB-5: queues a corrected save only while Help improve recipe import is on, and never a save that kept what was read", async () => {
    await corrected("https://www.tiktok.com/@cook/video/off");
    expect(queued).toEqual([]);

    await db.household.updateMany({ data: { settings: { importCorrections: true } } });
    const { readId } = await corrected("https://www.tiktok.com/@cook/video/on");
    expect(queued).toEqual([{ queue: "send-import-report", data: { readId } }]);
    queued.length = 0;
    await corrected("https://www.tiktok.com/@cook/video/same", {
      title: "15 Minute Lemon Caper Cod",
    });
    expect(queued).toEqual([]);
  });

  it("FB-5: sends once without a note, retries while the intake can't take it, drops a refusal, and stops once off", async () => {
    await db.household.updateMany({ data: { settings: { importCorrections: true } } });
    const sent = await corrected("https://www.youtube.com/shorts/household");
    await expect(
      sendHouseholdReport(db, sent.readId, options(intake(503).fetcher)),
    ).rejects.toMatchObject({ code: "report_not_sent" });
    const { reports, fetcher } = intake(201);
    expect(await sendHouseholdReport(db, sent.readId, options(fetcher))).toBe("sent");
    expect(reports[0]).toMatchObject({ sentBy: "household", site: "youtube" });
    expect(reports[0]).not.toHaveProperty("note");
    expect(await sendHouseholdReport(db, sent.readId, options(fetcher))).toBe("skipped");

    const refused = await corrected("https://www.youtube.com/shorts/refused");
    expect(await sendHouseholdReport(db, refused.readId, options(intake(400).fetcher))).toBe(
      "refused",
    );
    expect(await sendHouseholdReport(db, refused.readId, options(fetcher))).toBe("skipped");

    const off = await corrected("https://www.youtube.com/shorts/off");
    await db.household.updateMany({ data: { settings: { importCorrections: false } } });
    expect(await sendHouseholdReport(db, off.readId, options(fetcher))).toBe("skipped");
    expect(reports).toHaveLength(1);
  });
});
