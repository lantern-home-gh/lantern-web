// shell.tsx: the paired display's frame (SPEC Section 8.3).

// The nav rail in landscape or the bottom bar in portrait, the header, the active tab's screen (router.ts), the stream
// that keeps it live, tells it when it has been revoked, and reloads it at an idle moment after a deploy, the display's
// settings applied live and editable here once an admin has entered a PIN, the parental lock (the PIN dialog, the lock
// button that shows who unlocked the display, the idle timer that locks it again), and the appliance side: no selection
// or context menu, the screen kept awake and its size reported for photos, and night mode on the schedule or from the
// rail's sleep button, lifted by a tap and held off by cook mode.

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Temporal, apiFetch, type Device } from "@app/shared";
import {
  CalendarDaysIcon,
  ClipboardCheckIcon,
  ImagesIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  LockIcon,
  MoonIcon,
  SettingsIcon,
  SquareCheckBigIcon,
  UtensilsIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as z from "zod";
import { IconButton } from "@/components/icon-button";
import { MemberAvatar } from "@/components/member-avatar";
import { NavRail } from "@/components/nav-rail";
import { Flyby, useFlyby } from "@/components/flyby";
import { HolidayAmbience } from "@/components/holiday-ambience";
import { TabBar, type TabItem } from "@/components/tab-bar";
import { useChangeStream } from "@/lib/change-stream";
import { useNewBuild, useReloadWhenIdle } from "@/lib/build";
import { useSectionTitle } from "@/lib/document-title";
import { claimOfflineCache, forgetLastOwner } from "@/lib/offline-cache";
import { useOfflineWindow } from "@/lib/offline-window";
import { queryKeys } from "@/lib/query-keys";
import { CelebrationQuietContext } from "@/lib/celebrate";
import { useHolidayMode } from "@/lib/holiday-mode";
import { useMealWarmup } from "@/lib/meal-warmup";
import { useChoreWarmup } from "@/lib/offline-chores";
import {
  useHousehold,
  useListBoard,
  useMembers,
  usePointsOn,
  useProducts,
  useRedemptions,
  useStores,
} from "@/lib/queries";
import { movedCalendarAddress } from "@/lib/calendar-address";
import { navigate, usePath } from "@/lib/navigation";
import { applyScreenTransitions, SCREEN_ENTER_CLASS, screenKey } from "@/lib/screen-transitions";
import { useNow } from "@/lib/use-now";
import { useMediaQuery } from "@/lib/use-media-query";
import { KeepAwakeProvider } from "@/lib/keep-awake";
import { prepareKeptMedia } from "@/lib/kept-media";
import { useMediaKeeper } from "@/lib/media-keeper";
import { useWakeLock } from "@/lib/use-wake-lock";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { setThemeMode } from "@/theme/theme";
import { useHouseholdTheme } from "@/theme/use-household-theme";
import { usePlanOffers } from "@/lib/plan";
import { useReporting } from "@/lib/reports";
import { MEMBERS_PARAM } from "../app/header";
import { HomeScreen } from "../app/screens/home/home";
import { KeyboardDock } from "./keyboard";
import { TodayPanel } from "./today-panel";
import { DisplayHeader } from "./header";
import { isNight, isNightActive, wakeNight } from "./night";
import { NightOverlay } from "./night-overlay";
import { ScreensaverOverlay } from "./screensaver-overlay";
import { useDarkStart, useLiftDarkStart } from "./use-dark-start";
import { useSaverStart } from "./use-saver-start";
import { useScreensaver, useScreensaverPhotos } from "./use-screensaver";
import { PinLockDialog } from "./pin-lock";
import { useReportScreen } from "./screen-report";
import { DISPLAY_TABS, displayPath, useDisplayRoute, type DisplayTab } from "./router";

/** Seconds without a touch or a key after which an unlocked display locks itself (DSP-4, "until the screen idles"). */
const IDLE_SECONDS = 60;
/** Seconds a tap keeps a display awake during its scheduled night (DSP-7). */
const WAKE_SECONDS = 60;

/** Each tab's icon on the rail and the bottom bar. */
const TAB_ICONS: Readonly<Record<DisplayTab, ReactNode>> = {
  home: <LayoutDashboardIcon />,
  calendar: <CalendarDaysIcon />,
  chores: <ClipboardCheckIcon />,
  meals: <UtensilsIcon />,
  lists: <ListChecksIcon />,
  todos: <SquareCheckBigIcon />,
  photos: <ImagesIcon />,
};

// The display's own settings, opened by an elevated admin, load when the sheet first opens (SPEC Section 12).
const DeviceForm = dynamic(
  () => import("../app/screens/displays/device-form").then((module) => module.DeviceForm),
  { ssr: false },
);

/** The calendar, loaded when the tab is first opened; Home is the screen a display opens on. */
const CalendarScreen = dynamic(
  () => import("../app/screens/calendar").then((module) => module.CalendarScreen),
  {
    loading: () => null,
  },
);

/** The Rewards screen, loaded when its page under Chores is first opened. */
const RewardsScreen = dynamic(
  () => import("../app/screens/rewards/rewards").then((module) => module.RewardsScreen),
  { loading: () => null },
);

/** The Chores screen, loaded when the tab is first opened. */
const ChoresScreen = dynamic(
  () => import("../app/screens/chores/chores").then((module) => module.ChoresScreen),
  {
    loading: () => null,
  },
);

/** The Meals screen, loaded when the tab is first opened. */
const MealsScreen = dynamic(
  () => import("../app/screens/meals/meals").then((module) => module.MealsScreen),
  {
    loading: () => null,
  },
);

/** The Lists screen, loaded when the tab is first opened. */
const ListsScreen = dynamic(
  () => import("../app/screens/lists/lists").then((module) => module.ListsScreen),
  {
    loading: () => null,
  },
);

/** The To-dos screen, loaded when the tab is first opened. */
const TodosScreen = dynamic(
  () => import("../app/screens/todos/todos").then((module) => module.TodosScreen),
  {
    loading: () => null,
  },
);

/** The Photos screen, loaded when the tab is first opened. */
const PhotosScreen = dynamic(
  () => import("../app/screens/photos/photos").then((module) => module.PhotosScreen),
  {
    loading: () => null,
  },
);

/** What each tab's screen is given. */
interface ScreenProps {
  /** This display: its no-PIN toggles, default view, and visible members. */
  readonly device: Device;
  /** Whether an adult's PIN is in force (DSP-4). */
  readonly elevated: boolean;
  /** Asks for a PIN, then runs the action. */
  readonly requestPin: (then: () => void) => void;
  /** The path's segments under the tab, such as a list's id. */
  readonly view: readonly string[];
  /** Whether the display stands in portrait, by its setting or, on `auto`, by the screen. */
  readonly portrait: boolean;
}

/**
 * Each tab's screen, shared with the app through `surface="display"`. Home is imported statically, as the screen
 * displays open on (DASH-1); the others load through `next/dynamic`, keeping the first load small.
 */
const DISPLAY_SCREENS: Readonly<Record<DisplayTab, (props: ScreenProps) => ReactNode>> = {
  // The household's arrangement: a display has no member of its own (DASH-2).
  // Checking a to-do on Home is a list write, as on To-dos: editLists, or a PIN (MEM-1).
  home: ({ device, elevated, requestPin }) => (
    <HomeScreen
      surface="display"
      memberIds={device.settings.visibleMemberIds}
      canEdit={device.settings.permissions.editLists || elevated}
      requestPin={requestPin}
      // Nobody touches it, so nothing to add with (DSP-2, #864).
      quickAdd={!device.settings.noTouch}
    />
  ),
  calendar: ({ device, elevated, requestPin }) => (
    <CalendarScreen
      canEdit={device.settings.permissions.editEvents || elevated}
      canDelete={elevated}
      surface="display"
      defaultView={device.defaultView}
      requestPin={requestPin}
      memberIds={device.settings.visibleMemberIds}
    />
  ),
  // A display completes anyone's chores without a PIN (MEM-1), credited to the column tapped (CHR-3); adding or
  // changing one is `activities.write`, behind an adult's PIN. Rewards is a page under Chores (#1212): a display asks
  // for anyone's rewards without a PIN, credited to the column tapped (MEM-1's `rewards.request`); answering a request
  // is `approvals.decide`, and changing the rewards `activities.write`, both behind an adult's PIN.
  chores: ({ device, elevated, requestPin, view }) =>
    view[0] === "rewards" ? (
      <RewardsScreen
        surface="display"
        memberIds={device.settings.visibleMemberIds}
        canDecide={elevated}
        canEdit={elevated}
        canDelete={elevated}
        requestPin={requestPin}
      />
    ) : (
      <ChoresScreen
        surface="display"
        view={view}
        defaultView={device.settings.choresView}
        memberIds={device.settings.visibleMemberIds}
        canEdit={elevated}
        canDelete={elevated}
        requestPin={requestPin}
      />
    ),
  // Planning meals and changing recipes are `activities.write`, which a display only has while an adult or admin's PIN
  // is in force (MEM-1); every write asks for one first otherwise.
  meals: ({ device, elevated, requestPin, view, portrait }) => (
    <MealsScreen
      surface="display"
      canEdit={elevated}
      canDelete={elevated}
      // Adding meals to the grocery list is a list write: editLists lets the display do it without a PIN.
      canAddToGroceries={device.settings.permissions.editLists || elevated}
      requestPin={requestPin}
      view={view}
      portrait={portrait}
    />
  ),
  // editLists lets the display write to lists without a PIN; deleting a list and moving an item to another aisle
  // always need an elevated adult or admin (MEM-1, docs/decisions/218-m4-permissions.md).
  lists: ({ device, elevated, requestPin, view, portrait }) => (
    <ListsScreen
      surface="display"
      canEdit={device.settings.permissions.editLists || elevated}
      canManage={elevated}
      requestPin={requestPin}
      view={view}
      oneList={portrait}
    />
  ),
  // To-dos are list items: editLists lets the display add, change, and check them and edit to-do lists without a PIN;
  // deleting a to-do list always needs an elevated adult or admin, as on Lists (MEM-1, LST-8).
  todos: ({ device, elevated, requestPin, view, portrait }) => (
    <TodosScreen
      surface="display"
      canEdit={device.settings.permissions.editLists || elevated}
      canManage={elevated}
      requestPin={requestPin}
      view={view}
      narrow={portrait}
      memberIds={device.settings.visibleMemberIds}
    />
  ),
  // Hiding and deleting a photo are records.delete, which a display has only with an adult's PIN (MEM-1, PHO-4).
  photos: ({ elevated, requestPin }) => (
    <PhotosScreen surface="display" canDelete={elevated} requestPin={requestPin} />
  ),
};

/**
 * Puts the display's orientation, text size, and appearance on `<html>` (DSP-2), where the stylesheet reads them:
 * the `portrait`/`landscape` variants follow `data-orientation`, `data-font-scale` sets the root font size,
 * `data-no-touch` hides the mouse pointer (#883), `data-screen-transitions` turns the tabs' fade off (#1182), and the
 * appearance sets `data-theme`. `auto` follows the screen.
 *
 * @param device - This display.
 */
function useDisplayAttributes(device: Device): void {
  const { orientation } = device;
  const { fontScale, noTouch, theme, screenTransitions } = device.settings;
  // Before the first tab paints, so a display with the fade off never starts one.
  useLayoutEffect(() => {
    applyScreenTransitions(screenTransitions);
    return () => {
      applyScreenTransitions(true);
    };
  }, [screenTransitions]);
  // The display's appearance is its own setting, kept as this browser's choice like a phone's (THM-1); "household"
  // clears it, so the household's default decides.
  useEffect(() => {
    setThemeMode(theme === "household" ? "auto" : theme);
  }, [theme]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fontScale = fontScale;
    const query = window.matchMedia("(orientation: portrait)");
    const apply = () => {
      root.dataset.orientation =
        orientation === "auto" ? (query.matches ? "portrait" : "landscape") : orientation;
    };
    apply();
    query.addEventListener("change", apply);
    return () => {
      query.removeEventListener("change", apply);
      delete root.dataset.orientation;
      delete root.dataset.fontScale;
    };
  }, [orientation, fontScale]);
  useEffect(() => {
    if (!noTouch) {
      return undefined;
    }
    const root = document.documentElement;
    root.dataset.noTouch = "";
    return () => {
      delete root.dataset.noTouch;
    };
  }, [noTouch]);
}

/**
 * The display, once paired.
 *
 * @param props - The device and what to do when it is revoked.
 * @param props.device - This display's record; its no-PIN toggles decide what the calendar lets it do.
 * @param props.onRevoked - Called when the stream reports the revocation, so the page returns to pairing.
 */
export function DisplayShell({
  device,
  onRevoked,
}: {
  readonly device: Device;
  readonly onRevoked: () => void;
}) {
  const t = useTranslations("display.rail");
  const pin = useTranslations("display.pin");
  const settingsText = useTranslations("display.settings");
  const nightText = useTranslations("display.night");
  const screensaverText = useTranslations("display.screensaver");
  const [settingsOpen, setSettingsOpen] = useState(false);
  useDisplayAttributes(device);
  useWakeLock();
  useHouseholdTheme();
  // The screen's size, so photos are rendered for the largest display (PHO-2).
  useReportScreen(device.id);

  // Night mode (DSP-7): the schedule on the household's wall clock, or the sleep button. A tap during the
  // scheduled night wakes the display for a minute; a tap ends a manual sleep, and in the scheduled night does both.
  const household = useHousehold();
  const localNow = useNow(household.data?.timezone ?? "UTC");
  const { night } = device.settings;
  const scheduledNight = night.enabled && isNight(night, localNow.toPlainTime());
  const [manualSleep, setManualSleep] = useState(false);
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    if (!awake) return undefined;
    const timer = setTimeout(() => {
      setAwake(false);
    }, WAKE_SECONDS * 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [awake]);
  // A screen such as cook mode keeps night mode away while it's open (MEAL-6); closing it in the night leaves the
  // display awake for a minute, as a tap would, rather than dark at once.
  const [holds, setHolds] = useState(0);
  const hold = useCallback(() => {
    setHolds((count) => count + 1);
    return () => {
      setHolds((count) => count - 1);
      setAwake(true);
    };
  }, []);
  const nightState = { manualSleep, scheduledNight, awake, keptAwake: holds > 0 };
  const nightActive = isNightActive(nightState);
  // The household's holiday mode (THM-5), never under reduced motion.
  const holiday = useHolidayMode();
  const wake = () => {
    const woken = wakeNight(nightState);
    setManualSleep(woken.manualSleep);
    setAwake(woken.awake);
  };
  const client = useQueryClient();
  const members = useMembers(true);
  const now = useNow("UTC");
  // A new build reloads the display at its next idle moment (DSP-9); `useReloadWhenIdle` is below, once the
  // elevation and the screensaver are known.
  const [newBuild, onBuild] = useNewBuild();
  useChangeStream({ onRevoked, onBuild });
  // The next month, every list, and the stores they're shown for stay fetched for when the server is gone (DSP-8).
  useOfflineWindow(household.data?.timezone ?? "UTC");
  useListBoard();
  useProducts();
  useStores();
  // This week's meals, recipes, and their photos, for the planner, cook mode, and tonight's dinner (DSP-8).
  useMealWarmup(household.data, { thumbnails: true });
  // Today's chores, so the Chores tab checks off with no signal (DSP-8).
  useChoreWarmup(household.data?.timezone ?? "UTC");
  // The offline cache is this display's (DSP-8); one left by another principal is thrown away. Then its store for
  // photos and clips is readied, after the claim, which may erase it, and only then is anything fetched ahead into it.
  const [storeOf, setStoreOf] = useState<string | null>(null);
  useEffect(() => {
    void claimOfflineCache(`device:${device.id}`, () => {
      forgetLastOwner(client, queryKeys.devices.current);
    })
      .then(prepareKeptMedia)
      .then(() => {
        setStoreOf(device.id);
      });
  }, [device.id, client]);
  useMediaKeeper(storeOf === device.id);
  // The tabs that have shipped, in SPEC Section 8.3's order (DSP-3); the route picks one, and `/display` itself opens
  // the display's home tab (DSP-2).
  const route = useDisplayRoute(device.settings.homeTab);
  // Usage and error reports (TEL-2): a screen whenever the route changes, while the household sends them.
  useReporting("display", route);
  // The tab names the section, and a page under it, such as the recap, puts its own heading in front (#1401).
  useSectionTitle(t(route.tab));
  // Before Home, a bare /display was the calendar: an address kept from then with the calendar's view in its query (a
  // kiosk's start page) goes on to /display/calendar with it (docs/decisions/497-display-home.md).
  const path = usePath();
  const bare = /^\/display\/?$/.test(path);
  useEffect(() => {
    if (!bare) return;
    const moved = movedCalendarAddress(window.location.search, displayPath("calendar"));
    if (moved !== null) navigate(moved, { replace: true });
  }, [bare]);
  // The orientation the stylesheet follows (useDisplayAttributes), for screens that lay out differently in portrait.
  const portraitScreen = useMediaQuery("(orientation: portrait)");
  const portrait =
    device.orientation === "auto" ? portraitScreen : device.orientation === "portrait";
  // The reward requests waiting for an adult, on the Chores tab, where Rewards is (RWD-4's in-app badge, #1212): a
  // display is the household's, so everyone at it sees them, and an adult answers after a PIN. None while points are
  // switched off (RWD-8).
  const pointsOn = usePointsOn();
  const waiting = useRedemptions("requested", pointsOn).data?.length ?? 0;
  const rewardsT = useTranslations("rewards");
  // Photos only where the household's plan offers them (HOST-1).
  const photosOn = usePlanOffers("photos");
  const items: TabItem<DisplayTab>[] = DISPLAY_TABS.filter(
    (tab) => tab !== "photos" || photosOn,
  ).map((tab) => ({
    value: tab,
    label: t(tab),
    icon: TAB_ICONS[tab],
    href: displayPath(tab),
    badge:
      tab === "chores" && pointsOn
        ? { count: waiting, label: rewardsT("badge", { count: waiting }) }
        : undefined,
  }));
  // A tab keeps the member filter (DSP-2's chips), and nothing else: each screen's own view starts fresh.
  const selectTab = (tab: DisplayTab) => {
    const filter = new URLSearchParams(window.location.search).get(MEMBERS_PARAM);
    const kept = new URLSearchParams(filter === null ? {} : { [MEMBERS_PARAM]: filter });
    navigate(kept.size === 0 ? displayPath(tab) : `${displayPath(tab)}?${kept.toString()}`);
  };
  // Kiosk hardening (DSP-5) on the whole document, so dialogs and sheets, which render outside this tree, have no
  // context menu either; the stylesheet does the rest under `html[data-surface="display"]`.
  useEffect(() => {
    const block = (event: Event) => {
      event.preventDefault();
    };
    document.addEventListener("contextmenu", block);
    return () => {
      document.removeEventListener("contextmenu", block);
    };
  }, []);

  // The parental lock (DSP-4). `pending` is the action that asked for a PIN; it runs once the display is elevated.
  const elevation =
    device.elevation !== null &&
    Temporal.Instant.compare(device.elevation.expiresAt, now.toInstant()) > 0
      ? device.elevation
      : null;
  const elevatedMember = members.data?.find((member) => member.id === elevation?.memberId);
  const [pending, setPending] = useState<{ then: () => void } | null>(null);
  const requestPin = (then: () => void) => {
    setPending({ then });
  };
  const refetchDevice = () => client.invalidateQueries({ queryKey: queryKeys.devices.current });
  const lockNow = async () => {
    await apiFetch(z.undefined(), "/devices/elevate", { method: "DELETE" });
    await refetchDevice();
  };
  // Locked again after a minute without a touch, and the record rechecked the moment the elevation expires. The
  // ref keeps the timers on the latest callbacks without restarting them on every render.
  const lockRef = useRef(lockNow);
  useEffect(() => {
    lockRef.current = lockNow;
  });
  useEffect(() => {
    if (elevation === null) return undefined;
    const lockSoon = () => {
      void lockRef.current().catch(() => undefined);
    };
    let idle = setTimeout(lockSoon, IDLE_SECONDS * 1000);
    const touched = () => {
      clearTimeout(idle);
      idle = setTimeout(lockSoon, IDLE_SECONDS * 1000);
    };
    const events = ["pointerdown", "keydown"] as const;
    for (const event of events) window.addEventListener(event, touched);
    const left = Math.max(0, now.toInstant().until(elevation.expiresAt).total("milliseconds"));
    const expiry = setTimeout(() => {
      void refetchDevice();
    }, left + 100);
    return () => {
      clearTimeout(idle);
      clearTimeout(expiry);
      for (const event of events) window.removeEventListener(event, touched);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the timers restart only when the elevation changes, not on every tick of the clock
  }, [elevation?.expiresAt.toString(), elevation?.memberId]);

  // The screensaver (PHO-3) after the display's idle minutes, never over night mode, a PIN unlock, an open dialog, the
  // keyboard, or a screen kept awake; while it's on, its photos stay fetched so it can start at once. A page that
  // reloaded during it starts dark and brings it back as soon as its photos are (#1645).
  const { screensaver: saver } = device.settings;
  const saverPhotos = useScreensaverPhotos(saver.albumIds, saver.enabled && photosOn);
  const darkStart = useDarkStart();
  const screensaver = useScreensaver({
    enabled: saver.enabled,
    idleMinutes: saver.idleMinutes,
    hasPhotos: saverPhotos.length > 0,
    night: nightActive,
    elevated: elevation !== null,
    keptAwake: holds > 0,
    resume: darkStart,
  });
  // The next one's playlist is drawn up while the display rests, so its first photos and clip are here before it starts.
  const saverStart = useSaverStart({
    photos: saverPhotos,
    order: saver.order,
    videos: saver.videos,
    resting: screensaver.resting && saver.enabled && photosOn && !nightActive,
    showing: screensaver.active,
  });
  // The holiday's fly-by (THM-5): three taps on the clock, or the holiday's own times on the household's clock. Not
  // under night mode or the screensaver, as its effect isn't.
  const flyby = useFlyby(holiday, !nightActive && !screensaver.active, localNow);
  useLiftDarkStart(darkStart, {
    saverShowing: screensaver.active,
    saverMayStart: saver.enabled && photosOn && !nightActive && elevation === null && holds === 0,
  });
  // A new build reloads the display at its next idle moment (DSP-9), fading the screensaver to black first.
  const darkening = useReloadWhenIdle(newBuild, {
    elevated: elevation !== null,
    asleep: nightActive,
    saverShowing: screensaver.active,
  });

  const lockButton =
    elevation === null ? (
      // Named as its tooltip reads, so voice control finds it by what it says (WCAG 2.5.3).
      <IconButton
        label={pin("unlock")}
        variant="ghost"
        size="lg"
        onClick={() => {
          requestPin(() => undefined);
        }}
      >
        <LockIcon />
      </IconButton>
    ) : (
      <IconButton
        label={pin("unlockedAs", { name: elevatedMember?.name ?? "" })}
        title={pin("lock")}
        variant="ghost"
        size="lg"
        onClick={() => {
          void lockNow().catch(() => undefined);
        }}
      >
        {elevatedMember === undefined ? (
          <LockIcon />
        ) : (
          <MemberAvatar
            name={elevatedMember.name}
            color={elevatedMember.color}
            emoji={elevatedMember.avatarEmoji}
            buddy={elevatedMember.buddyId ?? null}
            photoUrl={elevatedMember.avatarUrl}
            size="sm"
          />
        )}
      </IconButton>
    );
  const unlockers = (members.data ?? []).filter(
    (member) => (member.role === "admin" || member.role === "adult") && member.hasPin,
  );
  // An elevated admin can change this display's settings here (DSP-2).
  const settingsButton =
    elevatedMember?.role === "admin" ? (
      <IconButton
        label={settingsText("open")}
        variant="ghost"
        size="lg"
        onClick={() => {
          setSettingsOpen(true);
        }}
      >
        <SettingsIcon />
      </IconButton>
    ) : null;
  const sleepButton = (
    <IconButton
      label={nightText("sleep")}
      variant="ghost"
      size="lg"
      onClick={() => {
        setManualSleep(true);
      }}
    >
      <MoonIcon />
    </IconButton>
  );
  // The rail's foot in landscape; the header's end in portrait, where the rail gives way to the bottom tab bar.
  const footer = (
    <div className="flex flex-col items-center gap-2">
      {settingsButton}
      {sleepButton}
      {lockButton}
    </div>
  );
  const portraitActions = (
    <div className="ml-auto flex items-center gap-2 landscape:hidden">
      {settingsButton}
      {sleepButton}
      {lockButton}
    </div>
  );

  // A display nobody touches has no use for its tabs and buttons (#812): its screen takes their room.
  const { noTouch } = device.settings;
  return (
    <div className="flex h-dvh bg-bg text-text portrait:flex-col">
      <NightOverlay
        active={nightActive}
        style={night.style}
        label={nightText("wake")}
        onWake={wake}
      />
      {/* Not under night mode or the screensaver, which cover it anyway: a Pi needn't draw snow nobody sees. */}
      {holiday !== null && !nightActive && !screensaver.active && (
        <HolidayAmbience holiday={holiday} surface="display" />
      )}
      {flyby.flying && holiday !== null && <Flyby holiday={holiday} onDone={flyby.done} />}
      {(screensaver.active || screensaver.leaving) && (
        <ScreensaverOverlay
          photos={saverPhotos}
          start={saverStart}
          settings={saver}
          memberIds={device.settings.visibleMemberIds}
          leaving={screensaver.leaving}
          darkening={darkening}
          fromDark={screensaver.fromDark}
          label={screensaverText("end")}
          onEnd={screensaver.end}
        />
      )}
      {!noTouch && (
        <NavRail
          label={t("label")}
          items={items}
          value={route.tab}
          onSelect={selectTab}
          footer={footer}
          className="hidden landscape:flex"
        />
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Suspense fallback={null}>
          <DisplayHeader
            memberIds={device.settings.visibleMemberIds}
            actions={noTouch ? undefined : portraitActions}
            onClockTap={holiday === null ? undefined : flyby.tap}
          />
          <div className="flex min-h-0 flex-1">
            {/* Bottom padding keeps the grid above the fixed tab bar in portrait. */}
            <main
              className={cn(
                "flex min-h-0 min-w-0 flex-1 flex-col px-6 pb-4",
                !noTouch && "portrait:pb-24",
              )}
            >
              <KeepAwakeProvider hold={hold}>
                {/* Celebrations stay silent through the night's hours, or after the sleep button (THM-2). */}
                <CelebrationQuietContext value={scheduledNight || manualSleep}>
                  {/* Keyed by the screen, so each new one mounts it again and fades in (#1182). */}
                  <div
                    key={screenKey(path)}
                    className={cn("flex min-h-0 min-w-0 flex-1 flex-col", SCREEN_ENTER_CLASS)}
                  >
                    {DISPLAY_SCREENS[route.tab]({
                      device,
                      elevated: elevation !== null,
                      requestPin,
                      view: route.view,
                      portrait,
                    })}
                  </div>
                </CelebrationQuietContext>
              </KeepAwakeProvider>
            </main>
            {device.settings.todayPanel && route.tab !== "home" && (
              // Landscape only: a portrait display has no width to spare beside the calendar. Home's cards hold the
              // panel's sections, so it shows beside every tab but Home (SPEC Section 8.3).
              <TodayPanel
                memberIds={device.settings.visibleMemberIds}
                className="hidden w-80 shrink-0 flex-col gap-4 overflow-y-auto border-l border-border px-4 pb-4 landscape:flex"
              />
            )}
          </div>
        </Suspense>
      </div>
      {!noTouch && (
        <TabBar
          label={t("label")}
          items={items}
          value={route.tab}
          onSelect={selectTab}
          className="landscape:hidden"
        />
      )}
      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{settingsText("title", { name: device.name })}</SheetTitle>
            <SheetDescription>{settingsText("description")}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            <DeviceForm
              key={device.id}
              device={device}
              members={members.data ?? []}
              onSaved={() => {
                setSettingsOpen(false);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>
      {/* Off under night mode and the screensaver: quick add keeps its field focused, which would leave the keyboard
          lit and typing beneath them all night. */}
      <KeyboardDock
        enabled={
          device.settings.onScreenKeyboard && !noTouch && !nightActive && !screensaver.active
        }
      />
      <PinLockDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        members={unlockers}
        onElevated={() => {
          pending?.then();
          setPending(null);
        }}
      />
    </div>
  );
}
