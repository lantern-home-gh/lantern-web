// feeds.tsx: the app's Calendar feeds page: links that Google Calendar, Apple Calendar, Proton, or any calendar app can
// subscribe to, for the whole family or chosen members; making, changing, re-linking, and revoking them.

// For admins and adults; a link is shown once, when made or rotated.

"use client";

import { nowInstant, type MeResponse, type Member, type OutboundFeed } from "@app/shared";
import { PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { NavList, NavRow } from "@/components/nav-row";
import { Button } from "@/components/ui/button";
import { useMembers, useOutboundFeeds } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { FeedEditor } from "./feed-editor";
import { FeedLink } from "./feed-link";

export interface FeedsScreenProps {
  readonly me: MeResponse;
  /** The segment after `feeds`: nothing for the list, `new`, or a feed's id. */
  readonly selected: string | undefined;
}

/** The page and the editor under it. */
export function FeedsScreen({ me, selected }: FeedsScreenProps) {
  const t = useTranslations("app.feeds");
  const locale = useLocale();
  const feeds = useOutboundFeeds();
  const members = useMembers(true);
  // A link just made or rotated, shown until dismissed; it can't be fetched again.
  const [link, setLink] = useState<string | null>(null);
  const allowed = me.member?.role === "admin" || me.member?.role === "adult";

  if (!allowed) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-title">{t("title")}</h1>
        <p className="text-body text-text-muted">{t("adultsOnly")}</p>
      </section>
    );
  }

  if (link !== null) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-title">{t("title")}</h1>
        <FeedLink
          url={link}
          onDone={() => {
            setLink(null);
            navigate(appPath("feeds"));
          }}
        />
      </section>
    );
  }

  if (selected !== undefined && members.data !== undefined) {
    const feed = selected === "new" ? undefined : feeds.data?.find((f) => f.id === selected);
    if (selected === "new" || feed !== undefined) {
      return (
        <section className="flex flex-col gap-6">
          <ScreenTitle
            title={feed === undefined ? t("editor.newTitle") : feed.name}
            backTo={appPath("feeds")}
            backLabel={t("back")}
          />
          <FeedEditor key={selected} feed={feed} members={members.data} onLink={setLink} />
        </section>
      );
    }
  }

  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-title">{t("title")}</h1>
      <p className="text-body text-text-muted">{t("intro")}</p>
      {feeds.isSuccess && feeds.data.length === 0 && (
        <p className="text-body text-text-muted">{t("none")}</p>
      )}
      {(feeds.data?.length ?? 0) > 0 && (
        <NavList aria-label={t("title")}>
          {(feeds.data ?? []).map((feed) => (
            <NavRow
              key={feed.id}
              href={appPath("feeds", feed.id)}
              onNavigate={navigate}
              description={[scopeOf(feed, members.data ?? [], t("family"), locale), fetched(feed)]
                .filter(Boolean)
                .join(" · ")}
            >
              {feed.name}
            </NavRow>
          ))}
        </NavList>
      )}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => {
          navigate(appPath("feeds", "new"));
        }}
      >
        <PlusIcon data-icon="inline-start" />
        {t("add")}
      </Button>
    </section>
  );

  function fetched(feed: OutboundFeed): string {
    if (feed.lastFetchedAt === null) return t("notFetched");
    const hours = Math.round(feed.lastFetchedAt.until(nowInstant()).total("hours"));
    return t("fetched", {
      when:
        hours < 24
          ? relative.format(-hours, "hour")
          : relative.format(-Math.round(hours / 24), "day"),
    });
  }
}

/**
 * Whose events a feed carries: the whole family, or the members by name.
 *
 * @param feed - The feed.
 * @param members - The active members.
 * @param family - The words for the whole family.
 * @param locale - The page's locale, whose list format joins the names.
 * @returns The description.
 */
function scopeOf(
  feed: OutboundFeed,
  members: readonly Member[],
  family: string,
  locale: string,
): string {
  if (feed.memberIds === null) return family;
  const names = members.filter((m) => feed.memberIds?.includes(m.id)).map((m) => m.name);
  return new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
}
