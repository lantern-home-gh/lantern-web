// immich-album-chooser.tsx: the Immich albums an admin can show in Lantern, a switch each, with its photo count, or a
// note that Immich no longer lists it.
"use client";

import type { ImmichAlbumChoice } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Switch } from "@/components/ui/switch";

export interface ImmichAlbumChooserProps {
  readonly albums: readonly ImmichAlbumChoice[];
  /** Called with Immich's id for an album and whether it is now chosen. */
  readonly onChange: (id: string, chosen: boolean) => void;
  /** While a choice is being saved. */
  readonly disabled?: boolean;
}

/**
 * The chooser (PHO-5). A chosen album Immich no longer lists can only be switched off.
 *
 * @param props - The albums and the change.
 * @param props.albums - The albums, by name.
 * @param props.onChange - Called on a switch.
 * @param props.disabled - Whether the switches wait.
 * @returns The list.
 */
export function ImmichAlbumChooser({
  albums,
  onChange,
  disabled = false,
}: ImmichAlbumChooserProps) {
  const t = useTranslations("photos.immichChooser");
  if (albums.length === 0) return <p className="text-body text-text-muted">{t("none")}</p>;
  return (
    <ul aria-label={t("label")} className="flex flex-col divide-y">
      {albums.map((album) => (
        <AlbumRow key={album.id} album={album} onChange={onChange} disabled={disabled} />
      ))}
    </ul>
  );
}

/** One album's row. */
function AlbumRow({
  album,
  onChange,
  disabled,
}: {
  readonly album: ImmichAlbumChoice;
  readonly onChange: (id: string, chosen: boolean) => void;
  readonly disabled: boolean;
}) {
  const t = useTranslations("photos.immichChooser");
  const id = useId();
  const chosen = album.albumId !== null;
  return (
    <li className="flex min-h-12 items-center justify-between gap-4 py-2">
      <div className="flex min-w-0 flex-col">
        <span id={id} className="truncate text-body font-semibold">
          {album.name}
        </span>
        <span
          className={
            album.inImmich ? "text-caption text-text-muted" : "text-caption text-member-coral-ink"
          }
        >
          {album.inImmich ? t("count", { count: album.assetCount ?? 0 }) : t("gone")}
        </span>
      </div>
      <Switch
        aria-labelledby={id}
        checked={chosen}
        disabled={disabled || (!album.inImmich && !chosen)}
        onCheckedChange={(next) => {
          onChange(album.id, next);
        }}
      />
    </li>
  );
}
