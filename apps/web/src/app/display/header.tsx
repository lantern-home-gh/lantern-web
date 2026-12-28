// header.tsx: the display header's first row (SPEC Section 8.3): the date, the clock, the nearest countdown, the member
// chips, which keep their choice in the URL like the app's header so the calendar reads one source, and the weather.

"use client";

import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { useTapsOn } from "@/components/flyby";
import { MemberFilterChips } from "@/components/member-filter-chips";
import { OfflineStatus } from "@/components/offline-badge";
import { useHousehold, useMembers } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { MEMBERS_PARAM, readVisible, toggleMember } from "../app/header";
import { HeaderWeather } from "../app/screens/weather/header-weather";
import { DisplayCountdown } from "./countdowns";
import { DisplayMeals } from "./meals";

/** The date, the clock, the countdown, the chips, and the weather. */
export function DisplayHeader({
  memberIds = null,
  actions,
  onClockTap,
}: {
  /** The members the display shows (DSP-2); `null` for everyone. */
  readonly memberIds?: readonly string[] | null;
  /** Buttons at the header's end: the rail's lock, sleep, and settings, when the display stands in portrait. */
  readonly actions?: ReactNode;
  /** Counts a tap on the clock, three of which send the holiday's fly-by (THM-5); none while no holiday is chosen. */
  readonly onClockTap?: (at: number) => void;
}) {
  const t = useTranslations("app.header");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const household = useHousehold();
  const everyone = useMembers(true);
  // The members this display shows (DSP-2).
  const shown = (everyone.data ?? []).filter(
    (member) => memberIds === null || memberIds.includes(member.id),
  );
  const params = useSearchParams();
  const now = useNow(timeZone);
  const clockRef = useRef<HTMLParagraphElement>(null);
  useTapsOn(clockRef, onClockTap);
  const visible = readVisible(params.get(MEMBERS_PARAM));
  const date = now.toPlainDate().toLocaleString(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  // Portrait compresses the header (SPEC Section 8.3): the short date leaves the chips room beside the weather.
  const shortDate = now.toPlainDate().toLocaleString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const time = now.toLocaleString(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: household.data?.timeFormat === "h24" ? "h23" : "h12",
  });

  return (
    // The row wraps when it can't hold everything, as on a portrait tablet 768 to 1024 px wide, where the date, the
    // chips, and the buttons together are wider than the screen; the chips, the weather, and the buttons go to a
    // second line rather than past the edge of the page (#614).
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 px-6 pt-4 pb-2">
      <div className="flex shrink-0 items-baseline gap-4">
        {/* The short date in portrait and under 1600 px wide, where the row also holds today's meals and the chips. */}
        <h1 className="text-date">
          <span className="portrait:hidden max-[1600px]:hidden">{date}</span>
          <span className="hidden portrait:inline max-[1600px]:inline">{shortDate}</span>
        </h1>
        <p ref={clockRef} className="text-title font-semibold text-text-muted" data-testid="clock">
          {time}
        </p>
        <OfflineStatus className="self-center" />
      </div>
      <DisplayCountdown memberIds={memberIds} />
      <DisplayMeals memberIds={memberIds} />
      {shown.length > 0 && (
        <MemberFilterChips
          // Under 1600 px wide the avatars keep their room, and today's meals chip truncates instead: the row hardly
          // shrinks (0.01 against the meals chip's 1), so the meals chip gives way first. Once nothing else can, the
          // row scrolls within itself rather than widening the page, as it did on a portrait tablet (#614).
          className="min-w-0 flex-1 max-[1600px]:flex-[0_0.01_auto]"
          avatarsWhenNarrow
          label={t("members")}
          members={shown}
          visible={visible}
          onToggle={(id) => {
            toggleMember(
              params,
              shown.map((member) => member.id),
              visible,
              id,
            );
          }}
        />
      )}
      <HeaderWeather className="ml-auto" />
      {actions}
    </header>
  );
}
