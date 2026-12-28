// link-card.tsx: one linked household in Settings: its name, address, and last contact or error, a switch for each
// calendar and album this household can share with it, what it shares here, and Unlink.
"use client";

import type { LinkView } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

/** Something this household can share: a local calendar or an Immich album. */
export interface Shareable {
  readonly id: string;
  readonly name: string;
}

export interface LinkCardProps {
  readonly link: LinkView;
  /** This household's local calendars, which it can share. */
  readonly calendars: readonly Shareable[];
  /** This household's Immich albums, which it can share. */
  readonly albums: readonly Shareable[];
  /** When the other household was last heard from, in words ("5 minutes ago"); null before it ever was. */
  readonly contact: string | null;
  /** A share is being saved, so the switches wait. */
  readonly busy: boolean;
  readonly onShare: (kind: "calendars" | "albums", id: string, shared: boolean) => void;
  readonly onUnlink: () => void;
}

/**
 * A switch sharing one calendar or album, named by it and what it is.
 *
 * @param props - The thing, what it is, and its state.
 * @param props.name - Its name.
 * @param props.kind - "Calendar" or "Album".
 * @param props.checked - Whether it's shared.
 * @param props.disabled - While a share is saved.
 * @param props.onChange - Takes the new state.
 * @returns The row.
 */
function ShareSwitch({
  name,
  kind,
  checked,
  disabled,
  onChange,
}: {
  readonly name: string;
  readonly kind: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex min-h-12 items-center justify-between gap-4 py-1">
      <div className="flex min-w-0 flex-col">
        <span id={`${id}-name`} className="truncate text-body">
          {name}
        </span>
        <span id={`${id}-kind`} className="text-caption text-text-muted">
          {kind}
        </span>
      </div>
      <Switch
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-kind`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </li>
  );
}

/**
 * The card: the household and its state on top, then what this household shares with it beside what it shares here,
 * stacked on a phone.
 *
 * @param props - See {@link LinkCardProps}.
 * @param props.link - The link.
 * @param props.calendars - The calendars this household can share.
 * @param props.albums - The albums this household can share.
 * @param props.contact - The last contact in words.
 * @param props.busy - Whether a share is being saved.
 * @param props.onShare - Shares something or stops.
 * @param props.onUnlink - Asks to unlink.
 * @returns The card, as a list item.
 */
export function LinkCard({
  link,
  calendars,
  albums,
  contact,
  busy,
  onShare,
  onUnlink,
}: LinkCardProps) {
  const t = useTranslations("app.links.card");
  const name = link.peerName;
  // A link waiting to be linked again says so first: nothing goes to the other household until it is (#1938).
  const failing = link.relinkNeeded || link.errorCode !== null;
  const status = link.relinkNeeded
    ? t("relinkNeeded", { name })
    : link.errorCode !== null
      ? t("unreachable")
      : contact === null
        ? t("notHeard")
        : t("heard", { when: contact });
  const received = [
    ...link.received.calendars.map((calendar) => ({ ...calendar, kind: t("calendar") })),
    ...link.received.albums.map((album) => ({ ...album, kind: t("album") })),
  ];
  return (
    <li className="flex flex-col gap-4 px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-body font-semibold">{name}</span>
          <span className="text-caption break-all text-text-muted">{link.peerAddress}</span>
          <span
            className={
              failing ? "text-caption text-member-coral-ink" : "text-caption text-text-muted"
            }
          >
            {status}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t("unlinkFor", { name })}
          onClick={onUnlink}
        >
          {t("unlink")}
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-1">
          <h3 className="text-caption font-semibold tracking-wide text-text-muted uppercase">
            {t("sharesWith", { name })}
          </h3>
          {calendars.length + albums.length === 0 ? (
            <p className="text-caption text-text-muted">{t("nothingToShare")}</p>
          ) : (
            <ul className="flex flex-col">
              {calendars.map((calendar) => (
                <ShareSwitch
                  key={calendar.id}
                  name={calendar.name}
                  kind={t("calendar")}
                  checked={link.sharedCalendarIds.includes(calendar.id)}
                  disabled={busy}
                  onChange={(shared) => {
                    onShare("calendars", calendar.id, shared);
                  }}
                />
              ))}
              {albums.map((album) => (
                <ShareSwitch
                  key={album.id}
                  name={album.name}
                  kind={t("album")}
                  checked={link.sharedAlbumIds.includes(album.id)}
                  disabled={busy}
                  onChange={(shared) => {
                    onShare("albums", album.id, shared);
                  }}
                />
              ))}
            </ul>
          )}
        </section>
        <section className="flex min-w-0 flex-col gap-1">
          <h3 className="text-caption font-semibold tracking-wide text-text-muted uppercase">
            {t("sharesHere", { name })}
          </h3>
          {received.length === 0 ? (
            <p className="text-caption text-text-muted">{t("nothingYet")}</p>
          ) : (
            <ul className="flex flex-col">
              {received.map((item) => (
                <li key={item.id} className="flex min-h-12 flex-col justify-center py-1">
                  <span className="truncate text-body">{item.name}</span>
                  <span className="text-caption text-text-muted">{item.kind}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </li>
  );
}
