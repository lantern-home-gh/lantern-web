// integrations.tsx: Settings → Integrations: every service Lantern connects to, with its last sync and any error in
// plain language.

// Subscribed calendars (with Sync now and their provider's fix), calendar feeds (when an app last fetched each),
// holiday calendars, Immich (connected and its albums chosen here), list sync (added and removed here), the weather,
// recipe websites and the links in comments (on or off), place search, and the update check. Admins only.

"use client";

import { Temporal, nowInstant, type IntegrationsStatus, type MeResponse } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { useHousehold, useIntegrationsStatus } from "@/lib/queries";
import { usePlanOffers } from "@/lib/plan";
import { PlanOff } from "../plan-off";
import { appPath, navigate } from "../../router";
import { useSyncCalendar } from "../calendars/mutations";
import { useFeedErrorText } from "../calendars/sync-status";
import { ScreenTitle } from "../screen-title";
import { ImmichSection } from "./immich-section";
import { ListSyncSection } from "./list-sync-section";
import { UpdateCheckSection } from "./update-check";
import { DemoOff } from "../demo-off";

/** The page. */
export function IntegrationsScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.integrations");
  const settings = useTranslations("app.settings");
  const inboxWords = useTranslations("app.inbox");
  const aiWords = useTranslations("app.ai");
  const providers = useTranslations("app.calendars.providers");
  const locale = useLocale();
  const status = useIntegrationsStatus(me.member?.role === "admin");
  // Recipe import has no status of its own: it fetches only when a member pastes a link, so its switch is its state.
  const household = useHousehold();
  // Immich is photos, which a plan may leave out (HOST-1).
  const photosOn = usePlanOffers("photos");
  const sync = useSyncCalendar();
  const errorText = useFeedErrorText();
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const ago = (instant: Temporal.Instant) => {
    const minutes = Math.round(instant.until(nowInstant()).total("minutes"));
    if (Math.abs(minutes) < 60) return relative.format(-minutes, "minute");
    if (Math.abs(minutes) < 60 * 24) return relative.format(-Math.round(minutes / 60), "hour");
    return relative.format(-Math.round(minutes / (60 * 24)), "day");
  };

  if (me.member?.role !== "admin") {
    return (
      <section className="flex flex-col gap-4">
        <ScreenTitle
          title={t("title")}
          backTo={appPath("more", "settings")}
          backLabel={settings("back")}
        />
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      </section>
    );
  }

  const data: IntegrationsStatus = status.data ?? {
    calendars: [],
    feeds: [],
    holidays: [],
    weather: null,
    immich: null,
    inbox: null,
    ai: null,
    duplicates: null,
    listSyncs: [],
    links: [],
  };
  const weatherErrors = {
    weather_unreachable: t("weather.errors.unreachable"),
    weather_refused: t("weather.errors.refused"),
    weather_unreadable: t("weather.errors.unreadable"),
  };
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title={t("title")}
        backTo={appPath("more", "settings")}
        backLabel={settings("back")}
      />
      <DemoOff />
      <p className="text-body text-text-muted">{t("intro")}</p>

      <SettingsSection title={t("calendars.title")} description={t("calendars.description")}>
        {status.isSuccess && data.calendars.length === 0 && (
          <p className="text-body text-text-muted">{t("calendars.none")}</p>
        )}
        <ul aria-label={t("calendars.title")} className="flex flex-col divide-y">
          {data.calendars.map((calendar) => (
            <li key={calendar.id} className="flex flex-col gap-1 py-3">
              <span className="text-body font-semibold">{calendar.name}</span>
              <span className="text-caption text-text-muted">
                {calendar.provider === "other" ? calendar.host : providers(calendar.provider)}
              </span>
              <span
                role="status"
                className={
                  calendar.errorCode === null
                    ? "text-body text-text-muted"
                    : "text-body text-member-coral-ink"
                }
              >
                {calendar.errorCode !== null
                  ? errorText(calendar.provider, calendar.errorCode)
                  : calendar.lastSyncedAt === null
                    ? t("calendars.notYet")
                    : t("calendars.synced", { when: ago(calendar.lastSyncedAt) })}
              </span>
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={t("calendars.syncLabel", { name: calendar.name })}
                  pending={sync.isPending && sync.variables.id === calendar.id}
                  disabled={sync.isPending}
                  onClick={() => {
                    sync.mutate({ id: calendar.id });
                  }}
                >
                  {t("calendars.sync")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </SettingsSection>

      <SettingsSection title={t("feeds.title")} description={t("feeds.description")}>
        {status.isSuccess && data.feeds.length === 0 && (
          <p className="text-body text-text-muted">{t("feeds.none")}</p>
        )}
        <ul className="flex flex-col gap-2 text-body">
          {data.feeds.map((feed) => (
            <li key={feed.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate font-semibold">{feed.name}</span>
              <span className="shrink-0 text-text-muted">
                {feed.lastFetchedAt === null
                  ? t("feeds.notFetched")
                  : t("feeds.fetched", { when: ago(feed.lastFetchedAt) })}
              </span>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => {
            navigate(appPath("feeds"));
          }}
        >
          {t("feeds.manage")}
        </Button>
      </SettingsSection>

      <SettingsSection title={t("holidays.title")} description={t("holidays.description")}>
        {status.isSuccess && data.holidays.length === 0 && (
          <p className="text-body text-text-muted">{t("holidays.none")}</p>
        )}
        <ul className="flex flex-col gap-2 text-body">
          {data.holidays.map((calendar) => (
            <li key={calendar.id}>{calendar.name}</li>
          ))}
        </ul>
      </SettingsSection>

      {photosOn ? <ImmichSection status={data.immich} ago={ago} /> : <PlanOff feature="photos" />}

      <ListSyncSection ago={ago} />

      <SettingsSection title={t("links.title")} description={t("links.description")}>
        {status.isSuccess && (data.links ?? []).length === 0 && (
          <p className="text-body text-text-muted">{t("links.none")}</p>
        )}
        <ul className="flex flex-col gap-2 text-body">
          {(data.links ?? []).map((link) => (
            <li key={link.id} className="flex flex-wrap justify-between gap-x-3">
              <span className="min-w-0 truncate font-semibold">{link.peerName}</span>
              <span
                className={link.errorCode === null ? "text-text-muted" : "text-member-coral-ink"}
              >
                {link.errorCode !== null
                  ? t("links.unreachable")
                  : link.lastContactAt === null
                    ? t("links.notHeard")
                    : t("links.heard", { when: ago(link.lastContactAt) })}
              </span>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => {
            navigate(appPath("more", "settings", "links"));
          }}
        >
          {t("links.manage")}
        </Button>
      </SettingsSection>

      <SettingsSection title={t("inbox.title")} description={t("inbox.description")}>
        {status.isSuccess && (
          <>
            <p className="text-body">
              {data.inbox === null
                ? t("inbox.none")
                : t("inbox.mailbox", {
                    username: data.inbox.username,
                    host: data.inbox.host,
                    folder: data.inbox.folder,
                  })}
            </p>
            {data.inbox !== null && (
              <p className="text-body text-text-muted">
                {data.inbox.errorCode !== null
                  ? inboxWords(`errors.${data.inbox.errorCode}`)
                  : data.inbox.lastCheckedAt === null
                    ? t("inbox.notYet")
                    : t("inbox.checked", { when: ago(data.inbox.lastCheckedAt) })}
              </p>
            )}
          </>
        )}
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            navigate(appPath("more", "settings", "inbox"));
          }}
        >
          {data.inbox === null ? t("inbox.setUp") : t("inbox.manage")}
        </Button>
      </SettingsSection>

      <SettingsSection title={t("ai.title")} description={t("ai.description")}>
        {status.isSuccess && (
          <>
            <p className="text-body">
              {data.ai === null
                ? t("ai.none")
                : t("ai.using", {
                    provider: aiWords(`kinds.${data.ai.kind}`),
                    model: data.ai.model,
                  })}
            </p>
            {data.ai?.host != null && (
              <p className="text-body text-text-muted">{t("ai.at", { host: data.ai.host })}</p>
            )}
            {data.duplicates !== null && (
              <p className="text-body text-text-muted">
                {data.duplicates.errorCode !== null
                  ? t("ai.duplicatesFailed", {
                      error: aiWords(`failures.${data.duplicates.errorCode}`),
                    })
                  : data.duplicates.checkedAt === null
                    ? t("ai.duplicatesNotYet")
                    : t("ai.duplicatesChecked", { when: ago(data.duplicates.checkedAt) })}
              </p>
            )}
          </>
        )}
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            navigate(appPath("more", "settings", "ai"));
          }}
        >
          {data.ai === null ? t("ai.setUp") : t("ai.manage")}
        </Button>
      </SettingsSection>

      <SettingsSection title={t("weather.title")} description={t("weather.description")}>
        {status.isSuccess && (
          <p className="text-body">
            {data.weather === null
              ? t("weather.off")
              : data.weather.errorCode !== null
                ? weatherErrors[data.weather.errorCode]
                : data.weather.lastFetchedAt === null
                  ? t("weather.notYet")
                  : t("weather.fetched", { when: ago(data.weather.lastFetchedAt) })}
          </p>
        )}
        <p className="text-caption text-text-muted">{t("weather.credit")}</p>
      </SettingsSection>

      <SettingsSection title={t("recipes.title")} description={t("recipes.description")}>
        {household.isSuccess && (
          <p className="text-body">
            {household.data.settings.recipeImport ? t("recipes.on") : t("recipes.off")}
          </p>
        )}
      </SettingsSection>

      <SettingsSection title={t("linkPreviews.title")} description={t("linkPreviews.description")}>
        {household.isSuccess && (
          <p className="text-body">
            {household.data.settings.linkPreviews ? t("linkPreviews.on") : t("linkPreviews.off")}
          </p>
        )}
      </SettingsSection>

      <SettingsSection title={t("places.title")} description={t("places.description")}>
        <p className="text-caption text-text-muted">{t("places.credit")}</p>
      </SettingsSection>

      <UpdateCheckSection ago={ago} />
    </section>
  );
}
