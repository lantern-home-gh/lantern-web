// link-previews.int.test.ts: the previews of links in comments, fetched from a 127.0.0.1 server (allowlisted) that
// counts what it's asked for.

// Off, nothing is fetched; on, a page's title and a copy of its picture are kept and announced; a refusal is final,
// while a site that's down is tried again and then given up; and a deleted comment's links are left alone.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdtempSync } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Temporal, type ListComment } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { resolvePhotoPath } from "../files/photos";
import { openMedia } from "../photos/media";
import type { Principal } from "../principal";
import { listBoard } from "./board";
import { addListComment, deleteListComment } from "./comments";
import { fetchDueLinkPreviews } from "./link-previews";

process.env.APP_DATA_DIR = mkdtempSync(path.join(tmpdir(), "link-previews-"));

const db = getDb();
let server: http.Server;
let base = "";
let listId: string;
let itemId: string;
let writer: Principal;
let requests: string[] = [];
let agent = "";
let now = Temporal.Now.instant();

beforeAll(async () => {
  const picture = await sharp({
    create: { width: 1200, height: 630, channels: 3, background: "#aa7744" },
  })
    .jpeg()
    .toBuffer();
  server = http.createServer((request, response) => {
    const address = request.url ?? "/";
    requests.push(address);
    agent = request.headers["user-agent"] ?? "";
    if (address.endsWith(".jpg")) {
      response.writeHead(200, { "Content-Type": "image/jpeg" }).end(picture);
    } else if (address === "/refused") response.writeHead(403).end();
    else if (address === "/down") response.writeHead(503).end();
    else if (address === "/empty") {
      response.writeHead(200, { "Content-Type": "text/html" }).end("<html></html>");
    } else {
      response
        .writeHead(200, { "Content-Type": "text/html" })
        .end(
          `<!doctype html><title>x</title><meta property="og:title" content="Arc lamp"><meta property="og:image" content="${
            address === "/broken-picture" ? "/refused" : "/lamp.jpg"
          }">`,
        );
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  await db.household.create({
    data: {
      name: "Test",
      timezone: "UTC",
      locale: "en-US",
      weekStart: 1,
      timeFormat: "h12",
      units: "imperial",
    },
  });
  const member = await db.member.create({ data: { name: "Sam", color: "coral", role: "adult" } });
  writer = { kind: "user", userId: "user-sam", memberId: member.id, role: "adult" };
  const list = await db.list.create({
    data: { name: "Things to buy", color: "teal", icon: "🏠", type: "generic", sortOrder: 0 },
  });
  listId = list.id;
  itemId = (await db.listItem.create({ data: { listId, text: "Lamp", sortOrder: 0 } })).id;
});

afterAll(async () => {
  server.close();
  await db.$disconnect();
});

beforeEach(async () => {
  await db.listItemComment.deleteMany();
  await setPreviews(true);
  requests = [];
  now = Temporal.Now.instant().add({ seconds: 5 });
});

/**
 * Turns link previews on or off.
 *
 * @param linkPreviews - Whether they're on.
 */
async function setPreviews(linkPreviews: boolean): Promise<void> {
  await db.household.updateMany({ data: { settings: { linkPreviews } } });
}

const comment = async (text: string): Promise<ListComment> =>
  (await addListComment(db, writer, listId, itemId, { text })).comment;
const run = () =>
  fetchDueLinkPreviews(db, {
    version: "9.9.9",
    allowPrivateHosts: ["127.0.0.1"],
    now: () => now,
  });
const links = async () =>
  (await listBoard(db, writer))[0]?.items[0]?.comments?.flatMap((entry) => entry.links ?? []) ?? [];

describe("LST-13: link previews", () => {
  it("fetches nothing while they're off, then those waiting once they're on", async () => {
    await setPreviews(false);
    expect((await comment(`${base}/lamp is nice`)).links).toEqual([
      {
        url: `${base}/lamp`,
        status: "waiting",
        title: null,
        description: null,
        siteName: null,
        image: null,
      },
    ]);
    expect(await run()).toEqual({ ready: 0, failed: 0 });
    expect(requests).toEqual([]);

    await setPreviews(true);
    expect(await run()).toEqual({ ready: 1, failed: 0 });
    expect(requests).toEqual(["/lamp", "/lamp.jpg"]);
    expect(agent).toBe("Lantern/9.9.9 (self-hosted family hub; link preview)");
  });

  it("keeps the title and its own copy of the picture, which the contributor can't open", async () => {
    await comment(`${base}/lamp`);
    await run();
    const [link] = await links();
    expect(link).toMatchObject({ status: "ready", title: "Arc lamp" });
    // Fitted to the card's 900 px square.
    expect(link?.image).toMatchObject({ width: 900, height: 473 });
    const key = link?.image?.url.split("/").at(-1) ?? "";
    expect((await stat(resolvePhotoPath(key))).isFile()).toBe(true);
    const answer = await (
      await openMedia(db, writer, key)
    ).answer({
      range: null,
      head: false,
      signal: new AbortController().signal,
    });
    expect(answer.headers["Content-Type"]).toBe("image/webp");
    await expect(
      openMedia(db, { kind: "user", userId: "u", memberId: "m", role: "contributor" }, key),
    ).rejects.toThrow("There is no such picture.");
    // Settled, so it's never fetched again.
    now = now.add({ hours: 24 * 30 });
    requests = [];
    expect(await run()).toEqual({ ready: 0, failed: 0 });
    expect(requests).toEqual([]);
  });

  it("previews a link to a picture as the picture, and a page whose picture is refused without one", async () => {
    await comment(`${base}/photo.jpg and ${base}/broken-picture`);
    expect(await run()).toEqual({ ready: 2, failed: 0 });
    const [picture, page] = await links();
    expect(picture).toMatchObject({ status: "ready", title: null });
    expect(picture?.image).not.toBeNull();
    expect(page).toMatchObject({ status: "ready", title: "Arc lamp", image: null });
  });

  it("takes a refusal and a page that says nothing as final", async () => {
    await comment(`${base}/refused ${base}/empty`);
    expect(await run()).toEqual({ ready: 0, failed: 2 });
    expect((await links()).map((link) => link.status)).toEqual(["failed", "failed"]);
  });

  it("tries a site that's down three more times, further apart, then gives up", async () => {
    await comment(`${base}/down`);
    for (const minutes of [2, 15, 120]) {
      await run();
      expect((await links())[0]?.status).toBe("waiting");
      // Not due until its wait is over.
      now = now.add({ minutes: minutes - 1 });
      await run();
      now = now.add({ minutes: 1 });
    }
    await run();
    expect(requests).toEqual(["/down", "/down", "/down", "/down"]);
    expect((await links())[0]?.status).toBe("failed");
  });

  it("never fetches an address on the household's own network", async () => {
    await comment(`${base}/lamp`);
    await fetchDueLinkPreviews(db, { version: "9.9.9", allowPrivateHosts: [], now: () => now });
    expect(requests).toEqual([]);
    expect((await links())[0]?.status).toBe("failed");
  });

  it("leaves a deleted comment's links alone", async () => {
    const { id } = await comment(`${base}/lamp`);
    await deleteListComment(db, writer, listId, itemId, id);
    expect(await run()).toEqual({ ready: 0, failed: 0 });
    expect(requests).toEqual([]);
  });
});
