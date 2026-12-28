// crossfade.tsx: content that crossfades when it changes, the old fading out as the new fades in, both in one grid
// cell, for what changes by itself on the screensaver and Home's photo card.
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One layer of the cell: an id's content as it looked when it came on screen, and whether it is fading out. */
export interface FadeLayer<T> {
  readonly id: string;
  readonly content: T;
  readonly leaving: boolean;
  /** It came after the cell first showed, so it fades in; the cell's first content simply shows. */
  readonly arrived: boolean;
}

/**
 * The layers once the id changes: every other layer fades out, and the new id's comes back if it was fading out or
 * arrives after the rest. Layers keep their order, since a layer React moved would lose its transition halfway.
 *
 * @param layers - The layers so far.
 * @param id - The id now.
 * @param content - Its content now.
 * @returns The layers.
 */
export function nextLayers<T>(
  layers: readonly FadeLayer<T>[],
  id: string,
  content: T,
): FadeLayer<T>[] {
  const kept = layers.map((layer) =>
    layer.id === id ? { ...layer, content, leaving: false } : { ...layer, leaving: true },
  );
  return kept.some((layer) => layer.id === id)
    ? kept
    : [...kept, { id, content, leaving: false, arrived: true }];
}

/**
 * The layers once those fading out have gone.
 *
 * @param layers - The layers.
 * @returns The one on screen.
 */
export function settledLayers<T>(layers: readonly FadeLayer<T>[]): FadeLayer<T>[] {
  return layers.filter((layer) => !layer.leaving);
}

export interface CrossfadeProps {
  /**
   * What the content shows, as text: a new id crossfades to the new children, and the same id keeps them in place.
   * Content that looks different needs a different id, since the old content fades out as it looked when it came.
   */
  readonly id: string;
  /** How long the fade takes, in ms. */
  readonly ms: number;
  readonly children: ReactNode;
  /** The cell's classes: where it sits and how it aligns its layers. */
  readonly className?: string;
}

/**
 * The crossfade: the children in a grid cell, and when the id changes the old ones fading out where they were while
 * the new ones fade in over them, so nothing on a screen nobody touches changes in one frame. Each layer's opacity is
 * a transition, so a change back halfway turns from where it is. The layers add up where they match, as a view
 * transition's do, so what stays the same (the clock's hour as its minute turns) holds steady rather than dimming
 * halfway. Reduced motion makes it a swap (globals.css). The cell is as large as its largest layer until the old one
 * goes.
 *
 * @param props - The id, the fade's length, the content, and the cell's classes.
 * @param props.id - What the content shows.
 * @param props.ms - How long the fade takes.
 * @param props.children - The content.
 * @param props.className - The cell's classes.
 * @returns The cell.
 *
 * Side effects: a timer while a layer fades out.
 */
export function Crossfade({ id, ms, children, className }: CrossfadeProps) {
  const [layers, setLayers] = useState<readonly FadeLayer<ReactNode>[]>(() => [
    { id, content: children, leaving: false, arrived: false },
  ]);
  let shown = layers;
  // Adjusted while rendering, as React suggests for state that follows a prop, so the old content never misses a frame.
  if (!layers.some((layer) => layer.id === id && !layer.leaving)) {
    shown = nextLayers(layers, id, children);
    setLayers(shown);
  }
  const leaving = shown
    .filter((layer) => layer.leaving)
    .map((layer) => layer.id)
    .join("\n");
  useEffect(() => {
    if (leaving === "") return undefined;
    // NOTE: one timer for the layers fading out now: a change during the fade restarts it, which keeps an earlier
    // layer a little past its fade, already transparent.
    const timer = setTimeout(() => {
      setLayers(settledLayers);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [leaving, ms]);
  return (
    // Isolated, so the layers add up with each other and only then lie over what's beneath.
    <div className={cn("isolate grid", className)}>
      {shown.map((layer) => (
        <div
          key={layer.id}
          data-crossfade={layer.leaving ? "leaving" : "current"}
          aria-hidden={layer.leaving || undefined}
          className={cn(
            "col-start-1 row-start-1 min-w-0 mix-blend-plus-lighter transition-opacity ease-in-out",
            layer.leaving ? "opacity-0" : "opacity-100",
            // Fading in as it's added, from the opacity it starts with.
            layer.arrived && "starting:opacity-0",
          )}
          style={{ transitionDuration: `${String(ms)}ms` }}
        >
          {layer.leaving ? layer.content : children}
        </div>
      ))}
    </div>
  );
}
