// calendars.tsx: Settings → Calendars: the local calendars, the subscribed ones with their sync status, holiday
// calendars, and Birthdays, each with a way into its editor.

// The buttons that add a calendar, subscribe to one, or add holidays. Admins only; the editor and the forms are views
// under it.

"use client";

import type { MeResponse } from "@app/shared";
import { FlagIcon, LinkIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { NavList, NavRow } from "@/components/nav-row";
import { Button } from "@/components/ui/button";
import { useCalendars, useMembers } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { CalendarEditor } from "./calendar-editor";
import { HolidaysForm } from "./holidays-form";
import { SubscribeForm } from "./subscribe";
import { calendarGroups } from "./groups";
import { useSyncStatus } from "./sync-status";

export interface CalendarsScreenProps {
  readonly me: MeResponse;
  /** The segment after `calendars`: nothing for the list, `new`, `subscribe`, `holidays`, or a calendar's id. */
  readonly selected: string | undefined;
}

/** The Calendars screen and the editor under it. */
export function CalendarsScreen({ me, selected }: CalendarsScreenProps) {
  const t = useTranslations("app.calendars");
  const settings = useTranslations("app.settings");
  const calendars = useCalendars();
  const members = useMembers(true);
  const syncStatus = useSyncStatus();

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

  if (selected === "subscribe" && calendars.data !== undefined && members.data !== undefined) {
    return (
      <section className="flex flex-col gap-6">
        <ScreenTitle
          title={t("subscribe.title")}
          backTo={appPath("more", "settings", "calendars")}
          backLabel={settings("back")}
        />
        <SubscribeForm calendars={calendars.data} members={members.data} />
      </section>
    );
  }

  if (selected === "holidays" && calendars.data !== undefined && members.data !== undefined) {
    return (
      <section className="flex flex-col gap-6">
        <ScreenTitle
          title={t("holidays.title")}
          backTo={appPath("more", "settings", "calendars")}
          backLabel={settings("back")}
        />
        <HolidaysForm calendars={calendars.data} members={members.data} />
      </section>
    );
  }

  if (selected !== undefined && calendars.data !== undefined && members.data !== undefined) {
    const calendar = selected === "new" ? undefined : calendars.data.find((c) => c.id === selected);
    if (selected === "new" || calendar !== undefined) {
      return (
        <section className="flex flex-col gap-6">
          <ScreenTitle
            title={calendar === undefined ? t("editor.newTitle") : calendar.name}
            backTo={appPath("more", "settings", "calendars")}
            backLabel={settings("back")}
          />
          <CalendarEditor
            key={selected}
            calendar={calendar}
            calendars={calendars.data}
            members={members.data}
          />
        </section>
      );
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title={t("title")}
        backTo={appPath("more", "settings")}
        backLabel={settings("back")}
      />
      {/* By where they come from, each group under its heading (#1190). */}
      {calendarGroups(calendars.data ?? []).map((group) => (
        <section
          key={group.key}
          aria-labelledby={`calendars-${group.key}`}
          className="flex flex-col gap-2"
        >
          <h2
            id={`calendars-${group.key}`}
            className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
          >
            {t(`groups.${group.key}`)}
          </h2>
          <NavList aria-labelledby={`calendars-${group.key}`}>
            {group.calendars.map((calendar) => (
              <NavRow
                key={calendar.id}
                href={appPath("more", "settings", "calendars", calendar.id)}
                onNavigate={navigate}
                leading={
                  <span
                    aria-hidden
                    className="block size-3 rounded-full"
                    style={{ backgroundColor: `var(--member-${calendar.color}-accent)` }}
                  />
                }
                description={
                  !calendar.visible
                    ? t("hidden")
                    : calendar.kind === "birthdays"
                      ? t("birthdays")
                      : calendar.kind === "meals"
                        ? t("meals")
                        : calendar.kind === "todos"
                          ? t("todos")
                          : calendar.kind === "holiday"
                            ? t("holidays.kind")
                            : calendar.kind === "invited"
                              ? t("invited")
                              : calendar.kind === "linked"
                                ? t("linked")
                                : (syncStatus(calendar) ??
                                  t("members", { count: calendar.defaultMemberIds.length }))
                }
              >
                {calendar.name}
              </NavRow>
            ))}
          </NavList>
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            navigate(appPath("more", "settings", "calendars", "new"));
          }}
        >
          <PlusIcon data-icon="inline-start" />
          {t("add")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            navigate(appPath("more", "settings", "calendars", "subscribe"));
          }}
        >
          <LinkIcon data-icon="inline-start" />
          {t("subscribe.button")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            navigate(appPath("more", "settings", "calendars", "holidays"));
          }}
        >
          <FlagIcon data-icon="inline-start" />
          {t("holidays.button")}
        </Button>
      </div>
    </section>
  );
}
