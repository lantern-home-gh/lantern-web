// appearance-picker.tsx: a device's own appearance: Auto (the household's default, else the device's own setting),
// Seasonal, light, dark, or a colour theme, kept in this browser.

// The theme script applies it before the next page's first paint.
"use client";

import { THEME_CHOICES } from "@app/shared";
import { useSyncExternalStore } from "react";
import { ThemePicker } from "@/components/theme-picker";
import {
  readThemeMode,
  seasonPreview,
  setThemeMode,
  subscribeThemeMode,
  type ThemeMode,
} from "@/theme/theme";

export interface AppearancePickerProps {
  /** Names the group. */
  readonly label: string;
  /** Each mode's name. */
  readonly modeName: (mode: ThemeMode) => string;
  /** Keeps the label for screen readers only, where a heading above already names the tiles. */
  readonly legendHidden?: boolean;
}

const MODES: readonly ThemeMode[] = ["auto", "seasonal", ...THEME_CHOICES];

/** The theme tiles: the stored choice is checked, and choosing another stores and applies it at once. */
export function AppearancePicker({ label, modeName, legendHidden }: AppearancePickerProps) {
  // The stored choice, made in this tab or another; `auto` on the server, where there is no storage.
  const stored = useSyncExternalStore(subscribeThemeMode, readThemeMode, () => "auto" as const);
  return (
    <ThemePicker
      label={label}
      legendHidden={legendHidden}
      value={stored}
      options={MODES.map((mode) => ({
        value: mode,
        label: modeName(mode),
        theme: mode === "auto" ? null : mode === "seasonal" ? seasonPreview() : mode,
      }))}
      onValueChange={(next) => {
        setThemeMode(next);
      }}
    />
  );
}
