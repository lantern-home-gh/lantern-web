// theme-picker.tsx: choosing a theme.

// A tile per option, each a small preview drawn in that theme's own tokens (the preview carries `data-theme` and
// `data-palette`, so the stylesheet's rules apply to it alone) and named under it, with a check on the chosen one, so
// colour is never the only signal. "Auto" and "the household's" previews show light and dark side by side. The editor
// themes (#1914), which aren't held to the contrast guarantees, stand in a group of their own after the rest, under a
// heading and a line that says so, still in the one radio group.
"use client";

import { isEditorTheme, schemeOf, type ThemeChoice } from "@app/shared";
import { useTranslations } from "next-intl";
import { CheckIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One option: its value, its name, and the theme its preview draws, or `null` for one that follows something else. */
export interface ThemeOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly theme: ThemeChoice | null;
}

export interface ThemePickerProps<Value extends string> {
  readonly label: string;
  readonly value: Value;
  readonly options: readonly ThemeOption<Value>[];
  readonly onValueChange: (value: Value) => void;
  readonly className?: string;
  /** Keeps the label for screen readers only, where a heading above already names the tiles. */
  readonly legendHidden?: boolean;
}

/**
 * A preview of one theme: its background, a card with two lines of text, and an accent dot.
 *
 * @param props - Which theme.
 * @param props.theme - The theme to draw.
 * @param props.className - Size and shape classes.
 */
function Preview({
  theme,
  className,
}: {
  readonly theme: ThemeChoice;
  readonly className?: string;
}) {
  const palette = theme === "light" || theme === "dark" ? undefined : theme;
  return (
    <span
      data-theme={schemeOf(theme)}
      data-palette={palette}
      className={cn("flex items-end bg-bg p-1.5", className)}
    >
      <span className="flex w-full flex-col gap-1 rounded-md bg-surface p-1.5 shadow-card">
        <span className="h-1.5 w-3/4 rounded-full bg-text" />
        <span className="flex items-center gap-1">
          <span className="h-1.5 flex-1 rounded-full bg-text-muted" />
          <span className="size-2 rounded-full bg-brand" />
        </span>
      </span>
    </span>
  );
}

/**
 * The tiles' grid: three across below md, where a phone's screen fits three tiles of about 5.5rem, and from md as many
 * columns of at least 5.5rem as fit (#1788).
 */
export const THEME_GRID_CLASS =
  "grid grid-cols-3 gap-3 md:grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]";

/**
 * The tiles, in a fieldset named by the label: every theme, then the editor themes under their own heading and a line
 * saying they aren't checked for contrast and may be hard to read.
 */
export function ThemePicker<Value extends string>({
  label,
  value,
  options,
  onValueChange,
  className,
  legendHidden = false,
}: ThemePickerProps<Value>) {
  const t = useTranslations("app.editorThemes");
  const nameId = useId();
  const editorId = useId();
  const main = options.filter((option) => !isEditorTheme(option.theme));
  const editor = options.filter((option) => isEditorTheme(option.theme));
  const tile = (option: ThemeOption<Value>) => {
    const checked = option.value === value;
    let preview: ReactNode;
    if (option.theme === null) {
      preview = (
        <span className="grid h-14 grid-cols-2">
          <Preview theme="light" />
          <Preview theme="dark" />
        </span>
      );
    } else {
      preview = <Preview theme={option.theme} className="h-14" />;
    }
    return (
      <label
        key={option.value}
        data-slot="touch"
        className={cn(
          "relative flex cursor-pointer flex-col gap-1.5 rounded-card text-caption",
          "has-focus-visible:ring-2 has-focus-visible:ring-ring",
        )}
      >
        <input
          type="radio"
          name={nameId}
          value={option.value}
          checked={checked}
          onChange={() => {
            onValueChange(option.value);
          }}
          // Above the preview, invisible: the whole tile is the radio's hit area.
          className="absolute inset-0 z-10 size-full cursor-pointer appearance-none opacity-0"
          aria-label={option.label}
          aria-describedby={isEditorTheme(option.theme) ? editorId : undefined}
        />
        <span
          className={cn(
            "relative overflow-hidden rounded-lg border",
            checked ? "border-brand ring-2 ring-brand" : "border-border",
          )}
        >
          {preview}
          {checked && (
            <span
              aria-hidden
              className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-brand text-on-brand"
            >
              <CheckIcon className="size-3.5" />
            </span>
          )}
        </span>
        {/* Two lines at most, so a long name such as High contrast reads whole in a phone's narrower tile. */}
        <span aria-hidden className="line-clamp-2 text-center leading-tight break-words">
          {option.label}
        </span>
      </label>
    );
  };
  return (
    // NOTE: as wide as its container, at least. A settings card lines its content up at the start (items-start), which
    // left the fieldset as narrow as its content; an auto-filling grid that narrow has room for one column, so every
    // theme stood in one long column on a phone (#1788). min-w-0 drops a fieldset's default min-content minimum.
    <fieldset className={cn("flex w-full min-w-0 flex-col gap-2", className)}>
      <legend className={legendHidden ? "sr-only" : "mb-2 text-sm font-medium"}>{label}</legend>
      <div className={THEME_GRID_CLASS}>{main.map(tile)}</div>
      {editor.length > 0 && (
        // Kept true to the editors' own schemes rather than to WCAG (#1914), and said so here
        // and by each tile's description.
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-sm font-medium">{t("title")}</p>
          <p id={editorId} className="text-caption text-text-muted">
            {t("note")}
          </p>
          <div className={THEME_GRID_CLASS}>{editor.map(tile)}</div>
        </div>
      )}
    </fieldset>
  );
}
