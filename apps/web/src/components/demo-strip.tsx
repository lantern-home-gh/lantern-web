// demo-strip.tsx: the demo's strip in the app's top bar: that it's a demo kept in this browser, Start over, and the
// switch to the demo's wall display.

// The caller words everything, so this only lays it out.
"use client";

import { MonitorIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface DemoStripProps {
  /** Such as "Demo: everything stays in this browser". */
  readonly text: string;
  /** Such as "Demo", for a narrow top bar. */
  readonly shortText: string;
  readonly startOverLabel: string;
  /** Starts the demo over with a fresh household. */
  readonly onStartOver: () => void;
  /** Such as "Wall display", with what it opens; none leaves the switch out. */
  readonly switchTo?: { readonly label: string; readonly onSwitch: () => void };
}

/**
 * A pill in the app's top bar beside the sidebar's button, in the bar's own flow, so it takes room rather than
 * covering the controls under it (#1389): one line, shortened to "Demo" on a narrow bar, with Start over always shown.
 *
 * @param props - The words and Start over.
 * @param props.text - What the strip says.
 * @param props.shortText - What it says where the bar is narrow.
 * @param props.startOverLabel - Start over's label.
 * @param props.onStartOver - Starts the demo over.
 * @param props.switchTo - The switch to the other surface, if any.
 * @returns The strip.
 */
export function DemoStrip({
  text,
  shortText,
  startOverLabel,
  onStartOver,
  switchTo,
}: DemoStripProps) {
  return (
    <div
      role="status"
      className="flex min-w-0 shrink items-center gap-1 rounded-full border border-border bg-card py-0.5 ps-3 pe-0.5 text-caption whitespace-nowrap text-text"
    >
      <span className="truncate max-md:hidden">{text}</span>
      <span className="md:hidden">{shortText}</span>
      {switchTo !== undefined && (
        <Button type="button" variant="ghost" size="sm" onClick={switchTo.onSwitch}>
          <MonitorIcon aria-hidden />
          {switchTo.label}
        </Button>
      )}
      <Button type="button" variant="ghost" size="sm" onClick={onStartOver}>
        <RotateCcwIcon aria-hidden />
        {startOverLabel}
      </Button>
    </div>
  );
}
