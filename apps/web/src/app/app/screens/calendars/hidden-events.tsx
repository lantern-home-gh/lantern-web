// hidden-events.tsx: the hidden events of a calendar of imported events (a feed's, the invites, or a linked
// household's) in Settings, each with a button to show it again.
"use client";

import { useTranslations } from "next-intl";
import { SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { useHiddenEvents } from "@/lib/queries";
import { usePressed } from "@/lib/use-pressed";
import { useUpdateEvent } from "../calendar/mutations";

export interface HiddenEventsProps {
  readonly calendarId: string;
}

/** The section: the hidden series and single events by title, or a line saying how to hide one. */
export function HiddenEvents({ calendarId }: HiddenEventsProps) {
  const t = useTranslations("app.calendars.subscription");
  const hidden = useHiddenEvents(calendarId);
  const update = useUpdateEvent();
  const press = usePressed(update.isPending);
  const events = hidden.data ?? [];
  return (
    <SettingsSection title={t("hiddenTitle")}>
      {hidden.isSuccess && events.length === 0 && (
        <p className="text-body text-text-muted">{t("hiddenNone")}</p>
      )}
      {events.length > 0 && (
        <ul className="flex flex-col divide-y">
          {events.map((event) => (
            <li key={event.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate text-body">{event.title}</span>
              <Button
                type="button"
                variant="outline"
                aria-label={t("showLabel", { title: event.title })}
                {...press(event.id, () => {
                  void update.mutateAsync({ id: event.id, body: { hidden: false } });
                })}
              >
                {t("show")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
