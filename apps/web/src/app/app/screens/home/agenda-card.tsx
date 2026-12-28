// agenda-card.tsx: Home's agenda card: what's left of today's events in order, then the week ahead a line a day, with
// the forecast's highs and lows while weather is on. An event opens its detail, read only.
"use client";

import type { MemberColor, Occurrence, WeatherDay } from "@app/shared";
import dynamic from "next/dynamic";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AgendaDay, isOver, onDay } from "@/components/calendar/agenda";
import { LoadingLines } from "@/components/loading-skeletons";
import { toDate, toJsDate } from "@/components/calendar/time-grid";
import { DashboardCard } from "@/components/dashboard";
import { useCardRows } from "@/components/dashboard-grid";
import { HighLow, WeekAhead, type DayForecast } from "@/components/week-ahead";
import type { Surface } from "@/lib/navigation";
import {
  useCalendars,
  useHousehold,
  useMembers,
  useOccurrences,
  useWeatherForecast,
} from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { degrees, weatherKind } from "@/lib/weather";
import { MEMBERS_PARAM, readVisible } from "../../header";
import { useWeatherCondition } from "../weather/condition";
import { aheadDays, agendaOccurrences, agendaRange } from "./agenda";
import { AGENDA_WEEK, agendaDaysAhead } from "./capacity";
import { cardPath } from "./cards";
import { useDaysThatFit } from "./use-days-that-fit";

/** The event's detail, loaded when an event is first opened. */
const EventDetailSheet = dynamic(
  () => import("../calendar/detail").then((module) => module.EventDetailSheet),
  { ssr: false },
);

/** Nothing to do: Home's detail is read only, so it offers no edits. */
const ignore = () => undefined;

/**
 * The agenda card (DASH-1): today and the week ahead, from the occurrences the calendar reads, so it works offline and
 * follows change notices as the calendar does.
 *
 * @param props - The surface and the members it shows.
 * @param props.surface - The app or a display.
 * @param props.memberIds - The members a display shows, or null for everyone.
 */
export function AgendaCard({
  surface,
  memberIds,
}: {
  readonly surface: Surface;
  readonly memberIds: readonly string[] | null;
}) {
  const t = useTranslations("app.home.agenda");
  const cards = useTranslations("app.home.cards");
  const calendarText = useTranslations("app.calendar");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const now = useNow(timeZone);
  const today = now.toPlainDate();
  const household = useHousehold();
  const hourCycle = household.data?.timeFormat === "h24" ? "h24" : "h12";
  const members = useMembers();
  const calendars = useCalendars();
  const forecast = useWeatherForecast();
  const condition = useWeatherCondition();
  // As many days ahead as fit the room under Today, measured on Home's grid (#1814), or the rows' estimate stacked.
  const { fitRef, probeRef, days: ahead } = useDaysThatFit(agendaDaysAhead(useCardRows("agenda")));
  const occurrences = useOccurrences(agendaRange(today, timeZone, ahead));
  const [selected, setSelected] = useState<Occurrence | null>(null);
  // A display's header chips, as the calendar reads them; the app's Home has none.
  const chips = readVisible(useSearchParams().get(MEMBERS_PARAM));

  // A birthday arrives with the member's name as its title (MEM-3): the label is the client's to word.
  const shown = agendaOccurrences(
    occurrences.data ?? [],
    memberIds === null ? null : new Set(memberIds),
    chips,
  ).map((occurrence) =>
    occurrence.source === "birthday"
      ? { ...occurrence, title: calendarText("birthdayOf", { name: occurrence.title }) }
      : occurrence,
  );
  // An event leaves once it's over (#1206), the minute clock taking it off as it ends; all-day ones last the day.
  const todaysAll = onDay(shown, today, timeZone);
  const todays = todaysAll.filter((occurrence) => !isOver(occurrence, now.toInstant()));
  const memberColors = new Map<string, MemberColor>(
    (members.data ?? []).map((member) => [member.id, member.color]),
  );
  // The forecast's days while weather is on; none hides the weather (CAL-3).
  const days = forecast.data?.status === "ok" ? forecast.data.days : [];
  const dayOf = (day: string) => days.find((entry) => entry.date.toString() === day);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone });
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone,
  });
  const worded = (day: WeatherDay): DayForecast => ({
    kind: weatherKind(day.code),
    high: degrees(day.high, locale),
    low: degrees(day.low, locale),
    description: t("weather", {
      condition: condition(weatherKind(day.code)),
      high: degrees(day.high, locale),
      low: degrees(day.low, locale),
    }),
  });
  const todaysWeather = dayOf(today.toString());
  // The detail mounts at the first event opened, so its code loads then rather than with Home; it stays mounted after,
  // so it can close with its animation.
  const [opened, setOpened] = useState(false);
  const select = (occurrence: Occurrence) => {
    setOpened(true);
    setSelected(occurrence);
  };

  return (
    <DashboardCard
      title={cards("agenda")}
      detail={todays.length === 0 ? undefined : t("count", { count: todays.length })}
      aside={todaysWeather === undefined ? undefined : <HighLow forecast={worded(todaysWeather)} />}
      href={cardPath(surface, "agenda")}
    >
      {occurrences.isPending ? (
        <LoadingLines label={t("loading")} />
      ) : (
        <AgendaDay
          day={today}
          today={today}
          occurrences={todays}
          memberColors={memberColors}
          timeZone={timeZone}
          locale={locale}
          hourCycle={hourCycle}
          labels={{
            allDay: calendarText("allDay"),
            empty: todaysAll.length === 0 ? t("empty") : t("rest"),
          }}
          onSelect={select}
          heading={false}
        />
      )}
      {/* The week ahead's room: its previous sibling is Today, and the hidden probe gives its heading's and a line's
          heights as drawn (useDaysThatFit), clipped so it never adds empty scroll when no day fits. */}
      <div ref={fitRef} className="relative overflow-hidden">
        <div
          ref={probeRef}
          aria-hidden
          inert
          className="pointer-events-none invisible absolute inset-x-0 top-0"
        >
          <WeekAhead
            title={t("ahead")}
            nothing={t("nothing")}
            days={[{ key: "probe", label: "", summary: null }]}
          />
        </div>
        {ahead > 0 && (
          <WeekAhead
            title={ahead > AGENDA_WEEK ? t("comingUp") : t("ahead")}
            nothing={t("nothing")}
            days={aheadDays(shown, today, timeZone, ahead).map(({ day, occurrences: list }) => {
              const forecastDay = dayOf(day.toString());
              return {
                key: day.toString(),
                label: weekday.format(toDate(day, timeZone)),
                summary:
                  list.length === 0
                    ? null
                    : list
                        .map((occurrence) =>
                          occurrence.when.allDay
                            ? occurrence.title
                            : t("timed", {
                                title: occurrence.title,
                                time: time.format(toJsDate(occurrence.when.start)),
                              }),
                        )
                        .join(" · "),
                forecast: forecastDay === undefined ? undefined : worded(forecastDay),
              };
            })}
          />
        )}
      </div>
      {opened && (
        <EventDetailSheet
          occurrence={selected}
          onClose={() => {
            setSelected(null);
          }}
          members={members.data ?? []}
          calendars={calendars.data ?? []}
          timeZone={timeZone}
          locale={locale}
          hourCycle={hourCycle}
          canEdit={false}
          surface={surface}
          onEdit={ignore}
          onDelete={ignore}
          onAssign={ignore}
          onHide={ignore}
        />
      )}
    </DashboardCard>
  );
}
