// link-previews.ts: filling in the previews of the links in list comments: each page fetched once, what it says of
// itself kept, and its picture copied.

// LST-13 (docs/decisions/2068-link-previews.md). It runs in the worker, after the comment is saved, so a slow site never
// holds up a comment, and only while an admin has link previews on, since it reaches out to other sites (SPEC Section
// 9).

import { nowInstant, type Temporal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { getHouseholdSettings } from "../household/household";
import { downloadImage } from "../images/download";
import { sendJob } from "../jobs/queue";
import { createLogger } from "../logger";
import { storePhoto, type StoredPhoto } from "../photos/store";
import { RecipeFetchError, fetchRecipePage } from "../recipes/fetch";
import { readLinkPage, type LinkPage } from "./link-page";

const logger = createLogger("link-previews");

/** The worker's queue: sent to after a comment with links, and every minute by its schedule. */
export const LINK_PREVIEWS_QUEUE = "fetch-link-previews";

/** The most pages one run fetches; the next minute's run takes the rest. */
const BATCH = 20;

/** How long after each try the next may come, in minutes; after the last, the page is given up. */
const RETRY_MINUTES = [2, 15, 120] as const;

/** Failures that may pass: anything else, such as a refusal or a missing page, is the site's answer. */
const PASSING = new Set(["timeout", "unreachable", "rate_limited", "server_error"]);

/** How many of a page's pictures are tried. */
const IMAGE_CANDIDATES = 2;

/** The square a preview's picture fits, in pixels: a card is at most 28rem wide, at twice the density. */
const PREVIEW_SIZE = 900;

export interface LinkPreviewDeps {
  /** Lantern's version, for the user agent. */
  readonly version: string;
  /** Hosts allowed to resolve to private addresses (APP_ALLOW_PRIVATE_FETCH); the environment's by default. */
  readonly allowPrivateHosts?: readonly string[];
  /** The current instant; tests inject one. */
  readonly now?: () => Temporal.Instant;
}

/** A link this run has claimed. */
interface ClaimedLink {
  readonly id: string;
  readonly url: string;
  readonly attempts: number;
  readonly itemId: string;
}

/** What a try came to: a preview, a page that says nothing or won't be had, or one to try again. */
type Outcome =
  | { readonly kind: "ready"; readonly page: LinkPage; readonly photo: StoredPhoto | null }
  | { readonly kind: "failed" }
  | { readonly kind: "later" };

/**
 * Asks the worker for previews, while the household has them on. Called once the write that needs them has committed
 * (a comment with links, or the setting turned on), and never fails it: the worker's own schedule finds the links
 * within a minute anyway.
 *
 * @param db - The database client.
 *
 * Side effects: sends a `fetch-link-previews` job; logs one that can't be queued.
 */
export async function queueLinkPreviews(db: Db): Promise<void> {
  try {
    if (!(await getHouseholdSettings(db)).linkPreviews) return;
    await sendJob(LINK_PREVIEWS_QUEUE, {});
  } catch (error) {
    logger.warn({ err: error }, "Link previews couldn't be queued");
  }
}

/**
 * Takes the link that has waited longest, if one is due, and puts its next try off, so two runs at once never fetch
 * one page twice and a run cut off part way leaves the link to be tried again.
 *
 * @param db - The database client.
 * @param now - The current instant.
 * @returns The link, or null when none is due.
 */
async function claimLink(db: Db, now: Temporal.Instant): Promise<ClaimedLink | null> {
  const at = fromInstant(now);
  const rows = await db.$queryRaw<ClaimedLink[]>`
    WITH "due" AS (
      SELECT l."id", c."list_item_id"
      FROM "list_comment_link" l
      JOIN "list_item_comment" c ON c."id" = l."comment_id"
      WHERE l."status" = 'waiting' AND l."next_try_at" <= ${at} AND c."deleted_at" IS NULL
      ORDER BY l."next_try_at", l."id"
      LIMIT 1
      FOR UPDATE OF l SKIP LOCKED
    )
    UPDATE "list_comment_link" AS l
    SET "attempts" = l."attempts" + 1,
        "next_try_at" = ${at}::timestamptz + make_interval(mins => ${RETRY_MINUTES[0]}),
        "updated_at" = ${at}
    FROM "due"
    WHERE l."id" = "due"."id"
    RETURNING l."id", l."url", l."attempts", "due"."list_item_id" AS "itemId"`;
  return rows[0] ?? null;
}

/**
 * Copies the first of some pictures that works.
 *
 * @param db - The database client.
 * @param urls - Their addresses, best first.
 * @param referer - The page that names them, or undefined for a link that is a picture itself.
 * @param deps - The version and allowlist.
 * @returns The stored photo, or null when none worked, which leaves the preview without one.
 */
async function keepImage(
  db: Db,
  urls: readonly string[],
  referer: string | undefined,
  deps: LinkPreviewDeps,
): Promise<StoredPhoto | null> {
  for (const url of urls.slice(0, IMAGE_CANDIDATES)) {
    try {
      const bytes = await downloadImage(url, {
        version: deps.version,
        purpose: "link preview",
        ...(referer === undefined ? {} : { referer }),
        ...(deps.allowPrivateHosts === undefined
          ? {}
          : { allowPrivateHosts: deps.allowPrivateHosts }),
      });
      return await storePhoto(db, bytes, {
        source: "link",
        sourceRef: url,
        displaySize: PREVIEW_SIZE,
      });
    } catch {
      // A missing, refused, or unreadable picture doesn't stop the preview; the next candidate, or none.
    }
  }
  return null;
}

/**
 * Fetches a link's page and reads its preview.
 *
 * @param db - The database client.
 * @param link - The link.
 * @param locale - The household's locale, so a site answers in its language.
 * @param deps - The version and allowlist.
 * @returns What came of it.
 */
async function preview(
  db: Db,
  link: ClaimedLink,
  locale: string,
  deps: LinkPreviewDeps,
): Promise<Outcome> {
  try {
    const { html, finalUrl } = await fetchRecipePage(link.url, {
      locale,
      version: deps.version,
      purpose: "link preview",
      ...(deps.allowPrivateHosts === undefined
        ? {}
        : { allowPrivateHosts: deps.allowPrivateHosts }),
    });
    const page = await readLinkPage(html, finalUrl);
    const photo = await keepImage(db, page.imageUrls, finalUrl, deps);
    return page.title === null && photo === null
      ? { kind: "failed" }
      : { kind: "ready", page, photo };
  } catch (error) {
    if (!(error instanceof RecipeFetchError)) {
      // A page the reader can't cope with fails alone, rather than ending the run for the links after it.
      logger.error({ err: error, linkId: link.id }, "A link's page couldn't be read");
      return { kind: "failed" };
    }
    if (error.code === "not_html") {
      // A link to a picture itself: the picture is the preview.
      const photo = await keepImage(db, [link.url], undefined, deps);
      if (photo === null) return { kind: "failed" };
      const page = { title: null, description: null, siteName: null, imageUrls: [] };
      return { kind: "ready", page, photo };
    }
    return { kind: PASSING.has(error.code) ? "later" : "failed" };
  }
}

/**
 * Keeps what a try came to.
 *
 * @param db - The database client.
 * @param link - The link.
 * @param outcome - What came of it.
 * @param now - The current instant.
 *
 * Side effects: writes `list_comment_link`; publishes a `list_item` notice once the preview is settled. A picture whose
 * comment has gone meanwhile is left for the purge.
 */
async function settle(
  db: Db,
  link: ClaimedLink,
  outcome: Outcome,
  now: Temporal.Instant,
): Promise<void> {
  const minutes = RETRY_MINUTES[link.attempts - 1];
  if (outcome.kind === "later" && minutes !== undefined) {
    await db.listCommentLink.updateMany({
      where: { id: link.id },
      data: { nextTryAt: fromInstant(now.add({ minutes })) },
    });
    return;
  }
  await db.$transaction(async (tx) => {
    const { count } = await tx.listCommentLink.updateMany({
      where: { id: link.id, status: "waiting" },
      data:
        outcome.kind === "ready"
          ? {
              status: "ready",
              title: outcome.page.title,
              description: outcome.page.description,
              siteName: outcome.page.siteName,
              photoId: outcome.photo?.id ?? null,
            }
          : { status: "failed" },
    });
    if (count > 0) await publishChange(tx, ["list_item"], [link.itemId]);
  });
}

/**
 * Fetches the previews that are due, one page at a time: the job's work, both after a comment and on its schedule,
 * which also picks up links from before previews were turned on, and pages that couldn't be reached the first time.
 *
 * @param db - The database client.
 * @param deps - The version, the allowlist, and, for tests, the time.
 * @returns How many pages gave a preview, and how many didn't.
 *
 * Network calls: each link's page, through the SSRF guard, and up to two of its pictures; none while the household has
 * link previews off.
 *
 * Side effects: writes `list_comment_link`, and `photo` with its files; publishes `list_item` notices.
 */
export async function fetchDueLinkPreviews(
  db: Db,
  deps: LinkPreviewDeps,
): Promise<{ readonly ready: number; readonly failed: number }> {
  const done = { ready: 0, failed: 0 };
  const now = deps.now ?? nowInstant;
  for (let count = 0; count < BATCH; count += 1) {
    // Read again for each page, so turning previews off stops a run part way.
    const household = await db.household.findFirst({
      where: { singleton: true },
      select: { locale: true },
    });
    if (household === null || !(await getHouseholdSettings(db)).linkPreviews) break;
    const link = await claimLink(db, now());
    if (link === null) break;
    // A claim counts as a try before the page is fetched, so a page that brings the worker down each time is given up
    // too, without being fetched again.
    const outcome: Outcome =
      link.attempts > RETRY_MINUTES.length + 1
        ? { kind: "failed" }
        : await preview(db, link, household.locale, deps);
    await settle(db, link, outcome, now());
    done[outcome.kind === "ready" ? "ready" : "failed"] += 1;
  }
  return done;
}
