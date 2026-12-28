// native-bar.ts: the bottom bar drawn by the mobile app instead of the CSS one, where the host offers it (iOS's Liquid
// Glass): what the app sends it, the room it leaves the screens, and its taps (docs/decisions/979-app-bundle.md).
"use client";

import { useEffect, useRef, useState } from "react";
import { tabName } from "@/components/tab-bar";
import type {
  HostTabBar,
  HostTabBarAnswer,
  HostTabBarAppearance,
  HostTabBarState,
} from "@/lib/host";
import type { BarTab } from "./bottom-bar-items";
import type { PhoneBarModel } from "./phone-bar";

/**
 * Each tab's SF Symbol, the nearest to the icon the CSS bar and the sidebar draw. The budget's is a banknote, since SF
 * Symbols' wallet needs iOS 17 and the app runs from iOS 15.
 */
export const TAB_SYMBOLS: Readonly<Record<BarTab, string>> = {
  home: "square.grid.2x2",
  calendar: "calendar",
  chores: "list.bullet.clipboard",
  meals: "fork.knife",
  lists: "checklist",
  todos: "checkmark.square",
  photos: "photo.on.rectangle",
  budget: "banknote",
  more: "ellipsis",
};

/**
 * What the native bar is sent for the bar's model. It holds tabs only: no `add`, which the app reads as no round add
 * button (#1654).
 *
 * @param model - The bar's tabs, current tab, and whether it steps aside, from `usePhoneBarModel`.
 * @param phone - Whether the window is a phone's, under md; the bar shows only there, as the CSS one does.
 * @param scrolledAway - Whether the screen is being scrolled down through, so the bar slides away (`useScrollAway`).
 * @param appearance - The app's theme and accent (`useAppAppearance`), or null before they can be read.
 * @returns The state, with each badge as its text and its words in the tab's spoken name.
 */
export function hostTabBarState(
  model: PhoneBarModel,
  phone: boolean,
  scrolledAway: boolean,
  appearance: HostTabBarAppearance | null,
): HostTabBarState {
  return {
    visible: phone && !model.hidden,
    scrolledAway,
    ...(appearance === null ? {} : { appearance }),
    tabs: model.items.map((item) => {
      const count = item.badge?.count ?? 0;
      return {
        id: item.value,
        label: item.label,
        symbol: TAB_SYMBOLS[item.value],
        badge: count === 0 ? null : count > 9 ? "9+" : String(count),
        accessibilityLabel: tabName(item.label, item.badge) ?? item.label,
      };
    }),
    selected: model.current,
  };
}

/**
 * Whether a tapped id is one of the bar's tabs.
 *
 * @param model - The bar's model.
 * @param id - The id the app reported.
 * @returns The tab, or null for an id the bar doesn't hold.
 */
export function tappedTab(model: PhoneBarModel, id: string): BarTab | null {
  return model.items.find((item) => item.value === id)?.value ?? null;
}

/**
 * Keeps the native bar in step with the model: sends its state on every change, and turns a tap on a tab into what a
 * tap on the CSS bar does. Hides it when the shell goes.
 *
 * @param tabBar - The host's bar, or undefined for none (a browser, or an app without one).
 * @param state - What it shows, from {@link hostTabBarState}.
 * @param model - The bar's model, to read a tap against.
 * @param onSelect - What a tab's tap does: More opens the sheet, the rest crossfade to their screens.
 * @returns The app's last answer (the room the bar takes, and the display's corner radius where it can tell); null
 *   without a native bar, or before it has answered.
 * Side effects: calls the host's `update` and listens to `onTap`.
 */
export function useNativeBar(
  tabBar: HostTabBar | undefined,
  state: HostTabBarState,
  model: PhoneBarModel,
  onSelect: (tab: BarTab, href: string) => void,
): HostTabBarAnswer | null {
  const [answer, setAnswer] = useState<HostTabBarAnswer | null>(null);
  // The latest model and handler for the tap listener, which stays subscribed across renders.
  const latest = useRef({ model, onSelect });
  useEffect(() => {
    latest.current = { model, onSelect };
  });
  // Sent whole whenever any of it changes; the key keeps a render that changes nothing from calling the app.
  const key = JSON.stringify(state);
  useEffect(() => {
    if (tabBar === undefined) return;
    let current = true;
    void tabBar.update(JSON.parse(key) as HostTabBarState).then(
      (reply) => {
        if (current) setAnswer(reply);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [tabBar, key]);
  useEffect(() => {
    if (tabBar === undefined) return undefined;
    const unsubscribe = tabBar.onTap((id) => {
      const { model: m, onSelect: select } = latest.current;
      const tab = tappedTab(m, id);
      const item = m.items.find((i) => i.value === tab);
      if (tab !== null && item !== undefined) select(tab, item.href);
    });
    return () => {
      unsubscribe();
      // The shell is going (signed out, refused): nothing should stay drawn over whatever comes next.
      void tabBar.update({ visible: false, tabs: [], selected: null }).catch(() => undefined);
    };
  }, [tabBar]);
  return tabBar === undefined ? null : answer;
}

/**
 * The room to keep clear under a native bar, as `--app-bottom-bar`: what the app reported, but never less than the
 * CSS bar's own room (`--bottom-bar-css-room`). NOTE: the app's first answer can come before its bar knows the home
 * indicator's safe area, and nothing is reported until it answers at all, so a screen's end could stay under the bar.
 * None while the keyboard is up: the bar hides then, and the app shrinks the web view above the keyboard, so the room
 * would only squeeze a pinned screen, such as To-dos' list under its quick add, into what's left (lantern-mobile#60).
 *
 * @param room - The room the app reported, in CSS pixels, or null before it answers.
 * @param keyboardUp - Whether the on-screen keyboard is up (`useKeyboardUp`).
 * @returns A CSS length.
 */
export function nativeBarRoom(room: number | null, keyboardUp = false): string {
  if (keyboardUp) return "0px";
  return `max(${String(room ?? 0)}px, var(--bottom-bar-css-room))`;
}

/**
 * The screen's end, the spacer after each screen in the app's frame (shell.tsx): at least the home indicator's safe
 * area and, on a phone, the bottom bar's room plus 1rem, so the screen's end scrolls clear of the bar. Nothing while the
 * keyboard is up, so a screen runs right down to the keyboard's edge: the bar hides and keeps no room then, and the
 * keyboard covers the safe area (#1886, lantern-mobile#60).
 *
 * @param keyboardUp - Whether the on-screen keyboard is up (`useKeyboardUp`).
 * @returns The spacer's height, as a Tailwind class.
 */
export function screenEndClass(keyboardUp: boolean): string {
  return keyboardUp
    ? "h-0"
    : "h-[max(1rem,env(safe-area-inset-bottom),calc(var(--app-bottom-bar,0px)+1rem))]";
}

/**
 * The shell's `data-bottom-bar-room`, which keeps the CSS bar's room under each screen (globals.css): only where the
 * CSS bar shows, and not while the keyboard is up, when it hides (#1883). A modal keeps the room, so the screen under
 * it doesn't move.
 *
 * @param cssBar - Whether the CSS bar is the one shown: a phone's window, outside the app's native bar.
 * @param keyboardUp - Whether the on-screen keyboard is up (`useKeyboardUp`).
 * @returns `"css"`, or undefined for no attribute.
 */
export function cssBarRoom(cssBar: boolean, keyboardUp: boolean): "css" | undefined {
  return cssBar && !keyboardUp ? "css" : undefined;
}

/**
 * A CSS colour as `#rrggbb`, by painting it on a one-pixel canvas: the theme writes its colours in OKLCH and
 * color-mix(), which the app's native side can't read.
 *
 * @param color - A colour the browser can paint.
 * @returns Its sRGB hex, or null without a 2D canvas.
 */
function hexOf(color: string): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (context === null) return null;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * One of the theme's colours as `#rrggbb`, read through a hidden probe so its var() references resolve.
 *
 * @param name - The custom property, such as `--accent`.
 * @returns Its hex, or null when it can't be read.
 */
function themeColor(name: string): string | null {
  const probe = document.createElement("span");
  probe.style.display = "none";
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color === "" ? null : hexOf(color);
}

/**
 * The app's look as the native bar takes it: the theme's scheme on <html> and its accent.
 *
 * @returns It, or null when the colours can't be read.
 */
export function readAppAppearance(): HostTabBarAppearance | null {
  const accent = themeColor("--accent");
  const onAccent = themeColor("--on-accent");
  if (accent === null || onAccent === null) return null;
  return {
    scheme: document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
    accent,
    onAccent,
  };
}

/**
 * The app's look, kept current as the theme, palette, or accent changes, so the native bar follows the app rather
 * than the phone (#1641).
 *
 * @returns It, or null where it can't be read.
 * Side effects: watches <html>'s theme attributes.
 */
export function useAppAppearance(): HostTabBarAppearance | null {
  const [appearance, setAppearance] = useState(() =>
    typeof document === "undefined" ? null : readAppAppearance(),
  );
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setAppearance(readAppAppearance());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-palette", "data-accent"],
    });
    return () => {
      observer.disconnect();
    };
  }, []);
  return appearance;
}
