// phone-bar.tsx: the app's bottom bar on a phone: four screens, the usual or this device's choice, then More, which
// opens the sidebar's sheet with every other screen; the contributor's is Photos and More (bottom-bar-items.ts).
"use client";

import type { MeResponse } from "@app/shared";
import {
  CalendarDaysIcon,
  ClipboardCheckIcon,
  EllipsisIcon,
  ImagesIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  SquareCheckBigIcon,
  UtensilsIcon,
  WalletIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, type ReactNode } from "react";
import { BottomBar, type BottomBarItem } from "@/components/bottom-bar";
import type { TabBadge } from "@/components/tab-bar";
import { useSidebar } from "@/components/ui/sidebar";
import { lanternHost } from "@/lib/host";
import { usePointsOn, useRedemptions } from "@/lib/queries";
import { useBehindModal, useKeyboardUp } from "@/lib/screen-cover";
import { useScrollAway } from "@/lib/scroll-away";
import { useBudgetOn, usePlanOffers } from "@/lib/plan";
import { useBarChoice } from "./bottom-bar-choice";
import { badgeTab, barCurrent, barHref, barTabs, type BarTab } from "./bottom-bar-items";
import { hostTabBarState, nativeBarRoom, useAppAppearance, useNativeBar } from "./native-bar";
import { navigate, type AppRoute } from "./router";

/** Each tab's icon, the sidebar's for its screen. */
const ICONS: Readonly<Record<BarTab, ReactNode>> = {
  home: <LayoutDashboardIcon />,
  calendar: <CalendarDaysIcon />,
  chores: <ClipboardCheckIcon />,
  meals: <UtensilsIcon />,
  lists: <ListChecksIcon />,
  todos: <SquareCheckBigIcon />,
  photos: <ImagesIcon />,
  budget: <WalletIcon />,
  more: <EllipsisIcon />,
};

/** What the bar shows, translated and with its badge: what both the CSS bar and a native one are given. */
export interface PhoneBarModel {
  readonly items: readonly BottomBarItem<BarTab>[];
  readonly current: BarTab | null;
  /** Whether it steps aside: the keyboard is up, or a dialog, sheet, or full-screen mode covers the screen. */
  readonly hidden: boolean;
  /** Whether the keyboard is up, when no room is kept for the bar either (#1883). */
  readonly keyboard: boolean;
}

/**
 * The bar's tabs for the signed-in person and this device's choice, translated, with the Rewards badge, the current
 * tab, and when to hide.
 *
 * @param me - The signed-in person.
 * @param route - Where the app is.
 * @returns The bar's model.
 */
export function usePhoneBarModel(me: MeResponse, route: AppRoute): PhoneBarModel {
  const t = useTranslations("app.sidebar");
  const tabs = useTranslations("app.tabs");
  const rewardsT = useTranslations("rewards");
  const role = me.member?.role;
  const decides = role === "admin" || role === "adult";
  const pointsOn = usePointsOn();
  // The reward requests waiting for an answer (RWD-4's badge), for those who give one, as the sidebar shows them.
  const waiting = useRedemptions("requested", pointsOn && decides).data?.length ?? 0;
  const budgetOn = useBudgetOn();
  const photosOn = usePlanOffers("photos");
  const shown = barTabs(role, useBarChoice(), budgetOn, photosOn);
  const badged = badgeTab(shown);
  const badge: TabBadge | undefined =
    decides && waiting > 0
      ? { count: waiting, label: rewardsT("badge", { count: waiting }) }
      : undefined;
  const items = shown.map((tab): BottomBarItem<BarTab> => ({
    value: tab,
    label: tab === "more" ? tabs("more") : t(tab),
    icon: ICONS[tab],
    href: barHref(tab),
    badge: tab === badged ? badge : undefined,
    opensMenu: tab === "more",
  }));
  const keyboard = useKeyboardUp();
  const covered = useBehindModal();
  return { items, current: barCurrent(route, shown), hidden: keyboard || covered, keyboard };
}

/**
 * Moves the app for a tab: More opens the sidebar's sheet, and any other tab crossfades to its screen.
 *
 * @returns The handler, given the tab and its address.
 */
export function usePhoneBarSelect(): (tab: BarTab, href: string) => void {
  const { setOpenMobile } = useSidebar();
  return (tab, href) => {
    if (tab === "more") setOpenMobile(true);
    else navigate(href, { motion: "fade" });
  };
}

/**
 * The bar: the CSS one on a phone, or, where the mobile app draws its own (the host's `tabBar`), that one, sent the
 * same tabs and answering its taps the same way.
 *
 * @param props - The bar's model, and whether the window is a phone's.
 * @param props.model - From {@link usePhoneBarModel}.
 * @param props.phone - Whether the window is under md, where the bar shows.
 * Side effects: with a native bar, keeps it in step (`useNativeBar`) and puts the room it takes on <html> as
 *   `--app-bottom-bar` (`nativeBarRoom`), which the screens keep clear of, and the display's corner radius as
 *   `--screen-radius` with `data-screen-radius`, which sheets at the screen's foot curve with.
 */
export function PhoneBar({
  model,
  phone,
}: {
  readonly model: PhoneBarModel;
  readonly phone: boolean;
}) {
  const t = useTranslations("app");
  const onSelect = usePhoneBarSelect();
  const tabBar = lanternHost()?.tabBar;
  const scrolledAway = useScrollAway(phone && tabBar !== undefined);
  const appearance = useAppAppearance();
  const state = hostTabBarState(model, phone, scrolledAway, appearance);
  const answer = useNativeBar(tabBar, state, model, onSelect);
  // Reserved from the start, before the app answers, and never less than the CSS bar would take.
  // None while the keyboard is up, when the bar hides and the app's web view ends above the keyboard (#1883).
  const nativeRoom =
    phone && tabBar !== undefined ? nativeBarRoom(answer?.room ?? null, model.keyboard) : null;
  const screenRadius = answer?.screenRadius ?? 0;
  useLayoutEffect(() => {
    if (nativeRoom === null) return undefined;
    const root = document.documentElement;
    root.style.setProperty("--app-bottom-bar", nativeRoom);
    return () => {
      root.style.removeProperty("--app-bottom-bar");
    };
  }, [nativeRoom]);
  // Sheets at the screen's foot curve with the display's corners where the app reports them (globals.css, #1641).
  useLayoutEffect(() => {
    if (screenRadius <= 0) return undefined;
    const root = document.documentElement;
    root.style.setProperty("--screen-radius", `${String(screenRadius)}px`);
    root.setAttribute("data-screen-radius", "");
    return () => {
      root.style.removeProperty("--screen-radius");
      root.removeAttribute("data-screen-radius");
    };
  }, [screenRadius]);
  if (!phone || tabBar !== undefined) return null;
  return (
    <BottomBar
      label={t("bottomBar")}
      items={model.items}
      value={model.current}
      onSelect={onSelect}
      hidden={model.hidden}
    />
  );
}
