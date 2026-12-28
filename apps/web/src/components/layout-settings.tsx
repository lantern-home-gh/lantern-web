// layout-settings.tsx: a Home layout and its scale edited inside a settings form: the household's, or a display's own,
// on a preview of the screen it shows on, or as the list where the grid has no room or the display stacks.
"use client";

import {
  DASHBOARD_SCALE,
  layoutCards,
  type DashboardCard as Card,
  type DashboardEntry,
  type PlacedEntry,
} from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";
import { DashboardCard } from "@/components/dashboard";
import { DashboardArranger } from "@/components/dashboard-arranger";
import { keepPlaces, phoneList } from "@/components/dashboard-edit";
import { DashboardEditor } from "@/components/dashboard-editor";
import { showsEditor, type PreviewFrame } from "@/components/layout-preview";
import { Slider } from "@/components/ui/slider";

export interface LayoutSettingsProps {
  /** The layout as the form holds it (none for the default, or as stored), and its scale. */
  readonly value: { readonly cards: readonly DashboardEntry[] | undefined; readonly scale: number };
  /** Called with the whole layout, placed, and the scale after each change. */
  readonly onChange: (value: { cards: PlacedEntry[]; scale: number }) => void;
  /** The cards this layout can show; the others keep their entries as they are (a display's This month). */
  readonly cards: ReadonlySet<Card>;
  /** The screen it's previewed at (`displayFrame`, or the household's wide Home). */
  readonly frame: PreviewFrame;
  /** A card's name, as Home titles it. */
  readonly nameOf: (card: Card) => string;
  readonly labels: {
    /** The cards' name: "Home's cards". */
    readonly grid: string;
    readonly handle: (name: string) => string;
    readonly show: (name: string) => string;
    readonly up: (name: string) => string;
    readonly down: (name: string) => string;
    readonly hidden: string;
    readonly place: (values: {
      name: string;
      column: number;
      row: number;
      width: number;
      height: number;
    }) => string;
    /** The slider's name and value: "Size", "100%". */
    readonly scale: string;
    readonly scaleValue: (value: number) => string;
    /** What the editor's cards say, as placeholders for what they'll show. */
    readonly cardHint: string;
    /** Said over the list where the display stacks its cards: the order is what it sets there. */
    readonly portrait: string;
    /** Said under the preview while the display hasn't reported its screen. */
    readonly fallback: string;
  };
}

/**
 * The layout's editor in a form (DASH-2, #1801): the Size slider, then either the `DashboardEditor` on a preview of the
 * screen, drawn at the frame's width and zoomed to fit the form, or, where the display stands in portrait (it stacks
 * its cards) or the form is a phone's, the list of cards in reading order, whose changes keep the wide layout's places
 * for the cards they didn't move or show (`keepPlaces`), so nothing here deals the layout again from its order.
 *
 * The editor's cards are placeholders named for the cards, since a settings form doesn't load every module's data.
 *
 * @param props - See {@link LayoutSettingsProps}.
 * @param props.value - The layout and its scale.
 * @param props.onChange - Called after each change.
 * @param props.cards - The cards this layout can show.
 * @param props.frame - The screen it's previewed at.
 * @param props.nameOf - A card's name.
 * @param props.labels - The words.
 */
export function LayoutSettings({
  value,
  onChange,
  cards,
  frame,
  nameOf,
  labels,
}: LayoutSettingsProps) {
  const roomRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  // NOTE: measured in a layout effect, through the observer's first report, so the first paint has the right choice.
  useLayoutEffect(() => {
    const element = roomRef.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => {
      setRoom(element.clientWidth);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const layout = layoutCards(value.cards);
  const editable = layout.filter((entry) => cards.has(entry.card));
  const untouched = layout.filter((entry) => !cards.has(entry.card));
  const change = (next: Partial<{ cards: PlacedEntry[]; scale: number }>) => {
    onChange({ cards: next.cards ?? layout, scale: next.scale ?? value.scale });
  };
  const list = phoneList(editable);
  return (
    <div ref={roomRef} className="flex min-w-0 flex-col gap-3">
      <div className="flex max-w-md items-center gap-3">
        <span aria-hidden className="text-body font-semibold">
          {labels.scale}
        </span>
        <Slider
          thumbLabel={labels.scale}
          valueText={labels.scaleValue}
          min={DASHBOARD_SCALE.min}
          max={DASHBOARD_SCALE.max}
          step={DASHBOARD_SCALE.step}
          value={value.scale}
          onValueChange={(scale: number | readonly number[]) => {
            change({ scale: typeof scale === "number" ? scale : (scale[0] ?? value.scale) });
          }}
        />
        <span className="w-12 text-body font-semibold tabular-nums">
          {labels.scaleValue(value.scale)}
        </span>
      </div>
      {room > 0 && showsEditor(frame, room) ? (
        <>
          {/* The screen's width at its own size, zoomed to fit the form; a display's grid always shows in landscape. */}
          <div className="overflow-hidden rounded-card border border-border bg-background p-2">
            <div
              data-orientation="landscape"
              style={{ width: frame.width, zoom: Math.min(1, (room - 18) / frame.width) }}
            >
              <DashboardEditor
                grid="display"
                layout={editable}
                scale={value.scale}
                render={(card) => (
                  <DashboardCard title={nameOf(card)}>
                    <p className="text-body text-text-muted">{labels.cardHint}</p>
                  </DashboardCard>
                )}
                nameOf={nameOf}
                labels={labels}
                onChange={(next) => {
                  change({ cards: [...next, ...untouched] });
                }}
              />
            </div>
          </div>
          {!frame.known && <p className="text-caption text-text-muted">{labels.fallback}</p>}
        </>
      ) : (
        <>
          {frame.portrait && <p className="text-body text-text-muted">{labels.portrait}</p>}
          <DashboardArranger
            label={labels.grid}
            entries={list}
            nameOf={nameOf}
            labels={labels}
            onChange={(next) => {
              change({ cards: keepPlaces([...next, ...untouched], layout) });
            }}
          />
        </>
      )}
    </div>
  );
}
