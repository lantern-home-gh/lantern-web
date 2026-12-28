// screensaver-fields.tsx: a display's screensaver settings: on or off, the idle minutes, the albums, the order, pan and
// zoom, the clock, weather, and caption overlays, and the dashboard cards. Part of the display settings form.
"use client";

import { SCREENSAVER_CARDS, type ScreensaverCard, type ScreensaverSettings } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { Chip } from "@/components/chip";
import { SegmentedControl } from "@/components/segmented-control";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { listedAlbumIds, toggledAlbumIds } from "./screensaver-albums";

/** The idle times offered, in minutes. */
const IDLE_MINUTES = [1, 5, 10, 15, 30, 60] as const;

export interface ScreensaverFieldsProps {
  readonly value: ScreensaverSettings;
  readonly onChange: (value: ScreensaverSettings) => void;
  /** The albums to choose from, named, Recently added's included. */
  readonly albums: readonly { readonly id: string; readonly name: string }[];
}

/**
 * The fields (PHO-3, DSP-2). Choosing no album means the whole library; a chosen album no longer listed counts as not
 * chosen, and the next album change drops it. The dashboard cards' choice shows only while they're on.
 *
 * @param props - The settings, their change, and the albums.
 * @param props.value - The settings as edited.
 * @param props.onChange - Called with the whole settings after each change.
 * @param props.albums - The albums offered.
 * @returns The fieldset.
 */
export function ScreensaverFields({ value, onChange, albums }: ScreensaverFieldsProps) {
  const t = useTranslations("photos.screensaver");
  const set = (patch: Partial<ScreensaverSettings>) => {
    onChange({ ...value, ...patch });
  };
  // Kept in the cards' own order, whichever is chosen first.
  const toggleCard = (card: ScreensaverCard, chosen: boolean) => {
    set({
      cardKinds: SCREENSAVER_CARDS.filter((kind) =>
        kind === card ? chosen : value.cardKinds.includes(kind),
      ),
    });
  };
  // An unlinked album's id stays in the settings; the chips show, and change, only the albums still listed (#1375).
  const chosenAlbums = listedAlbumIds(value.albumIds, albums);
  const toggleAlbum = (id: string, chosen: boolean) => {
    set({ albumIds: toggledAlbumIds(value.albumIds, albums, id, chosen) });
  };
  return (
    <FieldSet>
      <FieldLegend>{t("title")}</FieldLegend>
      <p className="text-caption text-text-muted">{t("hint")}</p>
      <SwitchRow
        label={t("enabled")}
        checked={value.enabled}
        onCheckedChange={(enabled) => {
          set({ enabled });
        }}
      />
      <Labelled label={t("idle")}>
        <SegmentedControl
          label={t("idle")}
          size="sm"
          className="max-w-full overflow-x-auto"
          value={String(value.idleMinutes)}
          onValueChange={(minutes) => {
            set({ idleMinutes: Number(minutes) });
          }}
          options={IDLE_MINUTES.map((minutes) => ({
            value: String(minutes),
            label: t("minutes", { count: minutes }),
          }))}
        />
      </Labelled>
      <Labelled label={t("albums")}>
        <div role="group" aria-label={t("albums")} className="flex flex-wrap gap-2">
          <Chip
            pressed={chosenAlbums.length === 0}
            onPressedChange={() => {
              set({ albumIds: [] });
            }}
          >
            {t("library")}
          </Chip>
          {albums.map((album) => (
            <Chip
              key={album.id}
              pressed={chosenAlbums.includes(album.id)}
              onPressedChange={(chosen) => {
                toggleAlbum(album.id, chosen);
              }}
            >
              {album.name}
            </Chip>
          ))}
        </div>
      </Labelled>
      <Labelled label={t("order")}>
        <SegmentedControl
          label={t("order")}
          size="sm"
          value={value.order}
          onValueChange={(order) => {
            set({ order });
          }}
          options={(["shuffle", "date"] as const).map((order) => ({
            value: order,
            label: t(`orders.${order}`),
          }))}
        />
      </Labelled>
      <SwitchRow
        label={t("panZoom")}
        checked={value.panZoom}
        onCheckedChange={(panZoom) => {
          set({ panZoom });
        }}
      />
      <SwitchRow
        label={t("videos")}
        checked={value.videos}
        onCheckedChange={(videos) => {
          set({ videos });
        }}
      />
      <SwitchRow
        label={t("clock")}
        checked={value.clock}
        onCheckedChange={(clock) => {
          set({ clock });
        }}
      />
      <SwitchRow
        label={t("weather")}
        checked={value.weather}
        onCheckedChange={(weather) => {
          set({ weather });
        }}
      />
      <SwitchRow
        label={t("caption")}
        checked={value.caption}
        onCheckedChange={(caption) => {
          set({ caption });
        }}
      />
      <SwitchRow
        label={t("cards")}
        checked={value.cards}
        onCheckedChange={(cards) => {
          set({ cards });
        }}
      />
      {value.cards && (
        <Labelled label={t("cardKinds")}>
          <div role="group" aria-label={t("cardKinds")} className="flex flex-wrap gap-2">
            {SCREENSAVER_CARDS.map((card) => (
              <Chip
                key={card}
                pressed={value.cardKinds.includes(card)}
                onPressedChange={(chosen) => {
                  toggleCard(card, chosen);
                }}
              >
                {t(`cardNames.${card}`)}
              </Chip>
            ))}
          </div>
        </Labelled>
      )}
    </FieldSet>
  );
}

/** A control with its label above it, shown; the control names itself to assistive technology. */
function Labelled({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span aria-hidden className="text-body">
        {label}
      </span>
      {children}
    </div>
  );
}

/** A switch with its label beside it. */
function SwitchRow({
  label,
  checked,
  onCheckedChange,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-8 items-center justify-between gap-4">
      <span id={id} className="text-body">
        {label}
      </span>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
