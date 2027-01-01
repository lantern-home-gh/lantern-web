// live.int.test.ts: a linked household's photo read as a screen asks for it, the other household answered by a fake
// fetch: what's asked and how it's signed, what gets through, and what each failure is called.

// The two households' own routes are tried together in the web app's links/media.int.test.ts. Here are the answers a
// Lantern wouldn't give: a proxy's, a hostile household's, and none at all.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mediaKey, nowInstant } from "@app/shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { uuidv7 } from "../ids";
import { LiveGate, MAX_STILL_BYTES } from "../integrations/immich/live";
import { openPicture, type PictureRequest } from "../photos/source";
import { linkPublicKey } from "./keys";
import { LINK_HEADERS, checkSignature } from "./signing";

const db = getDb();
const REMOTE = "0190f3a0-0000-7000-8000-00000000be01";
const PEER_LINK = "0190f3a0-0000-7000-8000-0000000000aa";
const ID = "0190f3a0-1234-7abc-8def-0123456789ab";
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const whole: PictureRequest = { range: null, head: false, signal: new AbortController().signal };

/** What the other household was asked, and what it answers. */
const asked: { path: string; headers: Headers }[] = [];
let answer: () => Response | Promise<Response> = () => new Response(JPEG);

const peer: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  asked.push({ path: `${url.pathname}${url.search}`, headers: new Headers(init?.headers) });
  return answer();
};

let linkId = "";

/**
 * Opens the photo through the link.
 *
 * @param rendition - The size a screen asks for.
 * @param options - What the call depends on besides the fake.
 * @param options.gate - The limits.
 * @param options.secret - The `APP_SECRET_KEY`.
 * @param options.signingClock - What the request is signed with.
 * @returns The picture.
 */
function open(
  rendition: "display" | "thumb" = "display",
  options: { gate?: LiveGate; secret?: string; signingClock?: typeof nowInstant } = {},
) {
  const row = {
    storage: "linked",
    source: "linked",
    sourceRef: REMOTE,
    sourceChecksum: null,
    linkId,
  } as const;
  return openPicture(db, row, mediaKey(ID, rendition, "webp"), { fetch: peer, ...options });
}

/**
 * A Lantern's own refusal.
 *
 * @param status - Its status.
 * @param code - Its code.
 * @returns The answer.
 */
const problem = (status: number, code: string) =>
  Response.json({ type: "about:blank", title: "No", status, code }, { status });

beforeEach(async () => {
  asked.length = 0;
  answer = () => new Response(JPEG);
  await db.link.deleteMany();
  // A link of its own for each test, so none meets another's pause.
  const made = await db.link.create({
    data: {
      peerLinkId: PEER_LINK,
      peerName: "Garcia",
      peerAddress: "http://a.local/",
      peerPublicKey: "A".repeat(43),
    },
  });
  linkId = made.id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("a linked household's picture", () => {
  it("LNK-2: is asked for with a signed request at the size a screen needs, and typed by its bytes", async () => {
    answer = () =>
      new Response(JPEG, { headers: { "content-type": "text/html", "set-cookie": "a=b" } });
    const large = await (await open()).answer(whole);
    expect(large).toMatchObject({
      status: 200,
      headers: { "Content-Type": "image/jpeg", "Content-Length": "8" },
    });
    expect(Object.keys(large.headers)).toEqual(["Content-Type", "Content-Length"]);
    expect(new Uint8Array(large.body as Uint8Array)).toEqual(JPEG);
    await (await open("thumb")).answer(whole);
    expect(asked.map(({ path }) => path)).toEqual([
      `/api/v1/links/media/${REMOTE}`,
      `/api/v1/links/media/${REMOTE}?size=thumb`,
    ]);
    const publicKey = await linkPublicKey(db);
    for (const { path, headers } of asked) {
      expect(headers.get(LINK_HEADERS.link)).toBe(PEER_LINK);
      expect(headers.get("accept-encoding")).toBe("identity");
      const parts = { method: "GET", path, body: new Uint8Array() };
      expect(await checkSignature(publicKey, parts, headers, nowInstant())).toBeNull();
    }
  });

  it("LNK-2: has an ETag from its row, so neither a 304 nor a HEAD asks the other household", async () => {
    const picture = await open();
    expect(picture.etag).toMatch(/^"linked-[0-9a-f]{32}"$/);
    expect(picture.etag).not.toBe((await open("thumb")).etag);
    expect(await picture.answer({ ...whole, head: true })).toEqual({
      status: 200,
      headers: {},
      body: null,
    });
    expect(asked).toEqual([]);
  });

  // A request can wait for its turn, and one signed over five minutes ago is refused (#1377).
  it("LNK-2: is asked for with the time it's sent", async () => {
    const sent = nowInstant().add({ minutes: 6 });
    await (await open("display", { signingClock: () => sent })).answer(whole);
    expect(asked[0]?.headers.get(LINK_HEADERS.timestamp)).toBe(String(sent.epochMilliseconds));
  });

  it.each([
    ["its Immich is down", () => problem(502, "immich_unreachable"), "link_unreachable"],
    [
      "a proxy answers for a stopped one",
      () => new Response("no", { status: 404 }),
      "link_unreachable",
    ],
    [
      "a proxy's own JSON says not found",
      () => Response.json({}, { status: 404 }),
      "link_unreachable",
    ],
    [
      "a sign-in page comes",
      () => new Response("<html>", { headers: { "content-type": "text/html" } }),
      "link_unreachable",
    ],
    ["it unlinked", () => problem(401, "link_unknown"), "link_refused"],
    ["its plan has no photos", () => problem(403, "not_in_plan"), "link_refused"],
    ["an SVG comes", () => new Response("<svg onload='alert(1)'/>"), "link_bad_response"],
    [
      "more than 15 MB comes",
      () => new Response(new Uint8Array(MAX_STILL_BYTES + 1)),
      "link_bad_response",
    ],
  ] as const)("LNK-2: is a 502 and not a missing photo when %s", async (_, answers, code) => {
    answer = answers;
    await expect((await open()).answer(whole)).rejects.toMatchObject({
      name: "UnavailableError",
      code,
    });
  });

  it("LNK-2: is missing only when the other Lantern says so", async () => {
    for (const code of ["not_found", "immich_not_found"]) {
      answer = () => problem(404, code);
      await expect((await open()).answer(whole)).rejects.toMatchObject({
        name: "NotFoundError",
        code: "link_not_found",
      });
    }
  });

  // The other household would refuse the request, and the link's own screen already tells an admin what to do.
  it("LNK-2: is refused before anything is sent while this household's key can't be read or the link is to be made again", async () => {
    await linkPublicKey(db);
    await expect(
      (await open("display", { secret: "another key, of another .env file" })).answer(whole),
    ).rejects.toMatchObject({ name: "UnavailableError", code: "link_paused" });
    await db.link.update({ where: { id: linkId }, data: { relinkNeededAt: new Date() } });
    await expect((await open()).answer(whole)).rejects.toMatchObject({ code: "link_paused" });
    expect(asked).toEqual([]);
  });

  it("LNK-2: fails at once for a while after the other household didn't answer, and only for that link", async () => {
    answer = () => Promise.reject(new TypeError("unreachable"));
    for (let i = 0; i < 3; i += 1) {
      await expect((await open()).answer(whole)).rejects.toHaveProperty("code", "link_unreachable");
    }
    expect(asked).toHaveLength(1);
    answer = () => new Response(JPEG);
    const silent = linkId;
    linkId = (
      await db.link.create({
        data: {
          peerLinkId: uuidv7(),
          peerName: "Okafor",
          peerAddress: "http://b.local",
          peerPublicKey: "B".repeat(43),
        },
      })
    ).id;
    expect((await (await open()).answer(whole)).status).toBe(200);
    linkId = silent;
  });

  it("LNK-2: waits for its turn, and gives it up when the browser leaves", async () => {
    const gate = new LiveGate({ stills: 1 });
    const read = async (signal = whole.signal) =>
      (await open("display", { gate })).answer({ ...whole, signal });
    let finish: (response: Response) => void = () => undefined;
    answer = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const first = read();
    await vi.waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    const browser = new AbortController();
    const second = read(browser.signal);
    const left = new Error("The browser left.");
    const given = expect(second).rejects.toBe(left);
    browser.abort(left);
    await given;
    const third = read();
    answer = () => new Response(JPEG);
    finish(new Response(JPEG));
    expect((await first).status).toBe(200);
    expect((await third).status).toBe(200);
    expect(asked).toHaveLength(2);
  });
});
