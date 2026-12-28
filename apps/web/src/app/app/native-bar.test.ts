// native-bar.test.ts: what the app sends the mobile app's native bottom bar, and how a tap is read back.

import { describe, expect, it } from "vitest";
import type { BottomBarItem } from "@/components/bottom-bar";
import type { BarTab } from "./bottom-bar-items";
import {
  cssBarRoom,
  hostTabBarState,
  nativeBarRoom,
  screenEndClass,
  TAB_SYMBOLS,
  tappedTab,
} from "./native-bar";
import type { PhoneBarModel } from "./phone-bar";

/**
 * A tab as `usePhoneBarModel` makes it.
 *
 * @param value - The tab.
 * @param label - Its label.
 * @param count - Reward requests waiting on it; none by default.
 * @returns The tab.
 */
function item(value: BarTab, label: string, count = 0): BottomBarItem<BarTab> {
  return {
    value,
    label,
    icon: null,
    href: value === "home" ? "/app" : `/app/${value}`,
    badge: count === 0 ? undefined : { count, label: `${String(count)} reward requests waiting` },
    opensMenu: value === "more",
  };
}

const MODEL: PhoneBarModel = {
  items: [
    item("home", "Home"),
    item("calendar", "Calendar"),
    item("lists", "Lists"),
    item("more", "More", 2),
  ],
  current: "calendar",
  hidden: false,
  keyboard: false,
};

describe("hostTabBarState", () => {
  // #1654: the bar holds tabs only, so no `add` goes, which the app reads as no round add button.
  it("sends the tabs translated, with their symbols, and the current tab, and no add button", () => {
    expect(hostTabBarState(MODEL, true, false, null)).toEqual({
      visible: true,
      scrolledAway: false,
      tabs: [
        {
          id: "home",
          label: "Home",
          symbol: "square.grid.2x2",
          badge: null,
          accessibilityLabel: "Home",
        },
        {
          id: "calendar",
          label: "Calendar",
          symbol: "calendar",
          badge: null,
          accessibilityLabel: "Calendar",
        },
        {
          id: "lists",
          label: "Lists",
          symbol: "checklist",
          badge: null,
          accessibilityLabel: "Lists",
        },
        {
          id: "more",
          label: "More",
          symbol: "ellipsis",
          badge: "2",
          accessibilityLabel: "More, 2 reward requests waiting",
        },
      ],
      selected: "calendar",
    });
  });

  // RWD-4: the badge reads as the CSS bar's does, capped at 9+.
  it("RWD-4: caps the badge's text at 9+", () => {
    const busy = { ...MODEL, items: [item("more", "More", 12)] };
    expect(hostTabBarState(busy, true, false, null).tabs[0]?.badge).toBe("9+");
  });

  it("hides the bar on a wide window, and while the model steps aside", () => {
    expect(hostTabBarState(MODEL, false, false, null).visible).toBe(false);
    expect(hostTabBarState({ ...MODEL, hidden: true }, true, false, null).visible).toBe(false);
  });

  it("has a symbol for every tab the bar can hold", () => {
    for (const symbol of Object.values(TAB_SYMBOLS)) expect(symbol).not.toBe("");
  });
});

describe("tappedTab", () => {
  it("reads a tap as one of the bar's tabs", () => {
    expect(tappedTab(MODEL, "lists")).toBe("lists");
  });

  // Only the tabs sent count: a stray id, such as the add button's from before #1654, does nothing.
  it("ignores the add button's old id and anything the bar doesn't hold", () => {
    expect(tappedTab(MODEL, "add")).toBeNull();
    expect(tappedTab(MODEL, "photos")).toBeNull();
  });
});

describe("nativeBarRoom", () => {
  // The app answered before its bar knew the home indicator's safe area, and the screens ended under it (#1634).
  it("never keeps less clear than the CSS bar, before the app answers or after a short answer", () => {
    expect(nativeBarRoom(null)).toBe("max(0px, var(--bottom-bar-css-room))");
    expect(nativeBarRoom(64)).toBe("max(64px, var(--bottom-bar-css-room))");
    expect(nativeBarRoom(98.5)).toBe("max(98.5px, var(--bottom-bar-css-room))");
  });
});

describe("hostTabBarState's appearance", () => {
  it("sends the app's theme and accent when read, and nothing for an app to follow before", () => {
    const appearance = { scheme: "dark", accent: "#2db3a6", onAccent: "#0b1514" } as const;
    expect(hostTabBarState(MODEL, true, false, appearance).appearance).toEqual(appearance);
    expect(hostTabBarState(MODEL, true, false, null)).not.toHaveProperty("appearance");
  });
});

// lantern-mobile#60: with the keyboard up, the hidden bar's room squeezed To-dos' list above the keyboard.
describe("the bar's room while the keyboard is up", () => {
  it("keeps none for the native bar or the CSS bar, and keeps the CSS bar's otherwise", () => {
    expect(nativeBarRoom(64, true)).toBe("0px");
    expect(nativeBarRoom(null, true)).toBe("0px");
    expect(nativeBarRoom(64, false)).toBe("max(64px, var(--bottom-bar-css-room))");
    expect(cssBarRoom(true, false)).toBe("css");
    expect(cssBarRoom(true, true)).toBeUndefined();
    expect(cssBarRoom(false, false)).toBeUndefined();
  });

  // #1886: the screen's end kept 1rem above the keyboard, a band of page between the list and the keyboard.
  it("ends the screen at the keyboard's edge, and clear of the bar and the safe area otherwise", () => {
    expect(screenEndClass(true)).toBe("h-0");
    expect(screenEndClass(false)).toContain("env(safe-area-inset-bottom)");
    expect(screenEndClass(false)).toContain("var(--app-bottom-bar,0px)+1rem");
  });
});
