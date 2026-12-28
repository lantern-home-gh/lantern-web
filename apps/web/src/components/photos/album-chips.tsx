// album-chips.tsx: the row of album chips above the photo grid (SPEC Section 8.9): All photos, Recently added, then
// the household's albums, one chosen at a time.
"use client";

import type { Album } from "@app/shared";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/chip";
import { cn } from "@/lib/utils";

export interface AlbumChipsProps {
  /** The albums, Recently added first, as `GET /albums` lists them; a contributor's are only theirs. */
  readonly albums: readonly Pick<Album, "id" | "name" | "kind">[];
  /** The album chosen; null for All photos. */
  readonly selected: string | null;
  readonly onSelect: (albumId: string | null) => void;
  /** Leaves out All photos, for a contributor, whose photos are only their albums'. */
  readonly withoutAll?: boolean;
  readonly className?: string;
}

/** The chips, scrolling sideways when they don't fit; pressing the chosen one again keeps it chosen. */
export function AlbumChips({
  albums,
  selected,
  onSelect,
  withoutAll = false,
  className,
}: AlbumChipsProps) {
  const t = useTranslations("photos.albums");
  return (
    <div
      role="group"
      aria-label={t("label")}
      className={cn("flex min-w-0 gap-2 overflow-x-auto pb-1", className)}
    >
      {!withoutAll && (
        <Chip
          pressed={selected === null}
          onPressedChange={() => {
            onSelect(null);
          }}
          className="shrink-0"
        >
          {t("all")}
        </Chip>
      )}
      {albums.map((album) => (
        <Chip
          key={album.id}
          pressed={selected === album.id}
          onPressedChange={() => {
            onSelect(album.id);
          }}
          className="shrink-0"
        >
          {album.kind === "recent" ? t("recent") : album.name}
        </Chip>
      ))}
    </div>
  );
}
