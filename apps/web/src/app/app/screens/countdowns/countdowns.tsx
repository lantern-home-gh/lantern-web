// countdowns.tsx: the app's Countdowns page: what is still to come, soonest first, each with its emoji, the time left,
// and its day; and, for those who may edit events, adding, changing, and deleting them.

// "Count down to this" in an event's detail opens the editor for that event (`?event=` and `?title=`).

"use client";

import type { MeResponse } from "@app/shared";
import { PlusIcon } from "lucide-react";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { toDate } from "@/components/calendar/time-grid";
import { NavList, NavRow } from "@/components/nav-row";
import { Button } from "@/components/ui/button";
import { useCountdowns, useMembers } from "@/lib/queries";
import { useCountdownText } from "@/lib/use-countdowns";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { CountdownEditor } from "./countdown-editor";

export interface CountdownsScreenProps {
  readonly me: MeResponse;
  /** The segment after `countdowns`: nothing for the list, `new`, or a countdown's id. */
  readonly selected: string | undefined;
}

/** The page and the editor under it. */
export function CountdownsScreen({ me, selected }: CountdownsScreenProps) {
  const t = useTranslations("app.countdowns");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const countdowns = useCountdowns();
  const members = useMembers(true);
  const text = useCountdownText();
  const params = useSearchParams();
  const canEdit = me.member?.role === "admin" || me.member?.role === "adult";
  const day = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  });

  if (canEdit && selected !== undefined && members.data !== undefined) {
    const countdown =
      selected === "new" ? undefined : countdowns.data?.find((c) => c.id === selected);
    if (selected === "new" || countdown !== undefined) {
      const eventId = params.get("event");
      return (
        <section className="flex flex-col gap-6">
          <ScreenTitle
            title={countdown === undefined ? t("editor.newTitle") : countdown.title}
            backTo={appPath("countdowns")}
            backLabel={t("back")}
          />
          <CountdownEditor
            key={selected}
            countdown={countdown}
            members={members.data}
            event={
              countdown === undefined && eventId !== null
                ? { id: eventId, title: params.get("title") ?? "" }
                : null
            }
          />
        </section>
      );
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-title">{t("title")}</h1>
      {countdowns.isSuccess && countdowns.data.length === 0 && (
        <p className="text-body text-text-muted">{t("none")}</p>
      )}
      {(countdowns.data?.length ?? 0) > 0 && (
        <NavList aria-label={t("title")}>
          {(countdowns.data ?? []).map((countdown) => (
            <NavRow
              key={countdown.id}
              href={canEdit ? appPath("countdowns", countdown.id) : undefined}
              onNavigate={navigate}
              leading={
                <span aria-hidden className="text-title">
                  {countdown.emoji ?? "⏳"}
                </span>
              }
              description={day.format(toDate(countdown.nextDate, timeZone, 12))}
            >
              {text(countdown)}
            </NavRow>
          ))}
        </NavList>
      )}
      {canEdit && (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          onClick={() => {
            navigate(appPath("countdowns", "new"));
          }}
        >
          <PlusIcon data-icon="inline-start" />
          {t("add")}
        </Button>
      )}
    </section>
  );
}
