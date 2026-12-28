// shell.tsx: the app's frame: the signed-in check, the sidebar (app-sidebar.tsx), and the active screen beside it, from
// the calendar to the lists and the Settings pages.

// The calendar screen carries its own toolbar, with the member filter chips.

"use client";

import { ApiError, nowInstant, type MeResponse } from "@app/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  createContext,
  Suspense,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { CountdownChip } from "@/components/countdown-chip";
import { LanternMark } from "@/components/lantern-mark";
import { Button } from "@/components/ui/button";
import { OfflineStatus } from "@/components/offline-badge";
import { UpdateNotice } from "@/components/update-notice";
import { FixedLayerContext } from "@/components/fixed-layer";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useChangeStream } from "@/lib/change-stream";
import { movedCalendarAddress } from "@/lib/calendar-address";
import { useNewBuild } from "@/lib/build";
import { useSectionTitle } from "@/lib/document-title";
import { lanternHost } from "@/lib/host";
import { HouseholdIntl } from "@/lib/household-intl";
import { claimOfflineCache, clearOfflineCache, forgetLastOwner } from "@/lib/offline-cache";
import { OfflineOwner, useWriteQueue } from "@/lib/offline-writes";
import { fetchedSince } from "@/lib/onboarding";
import { usePath } from "@/lib/navigation";
import { usePinnedPage } from "@/lib/pinned-page";
import { screenMotionRunning, usePopMotion, useScreenShown } from "@/lib/screen-motion";
import { useHousehold, useListBoard, useMe, useProducts, useStores } from "@/lib/queries";
import { queryKeys } from "@/lib/query-keys";
import { useMealWarmup } from "@/lib/meal-warmup";
import { useChoreWarmup } from "@/lib/offline-chores";
import {
  applyScreenTransitions,
  SCREEN_ENTER_CLASS,
  screenKey,
  useScreenTransitions,
} from "@/lib/screen-transitions";
import { useCountdownText, useHeaderCountdowns } from "@/lib/use-countdowns";
import { cn } from "@/lib/utils";
import { useHouseholdTheme } from "@/theme/use-household-theme";
import { useReporting } from "@/lib/reports";
import { AppSidebar } from "./app-sidebar";
import { PhoneBar, usePhoneBarModel } from "./phone-bar";
import { AppProviders } from "./providers";
import { appPath, isUnknownAppPath, navigate, useAppRoute } from "./router";
import { contributorMayOpen } from "./contributor-pages";
import { Onboarding } from "./onboarding/onboarding";
import { cssBarRoom, screenEndClass } from "./native-bar";
import { ReportsAsk } from "./reports-ask";
import { WhatsNew } from "./whats-new";
import { useSignOut } from "./sign-out";
import { CalendarScreen } from "./screens/calendar";
import { ProductsScreen } from "./screens/lists/products";
import { StoresScreen } from "./screens/lists/stores";
import { ListsScreen } from "./screens/lists/lists";
import { PhotosScreen } from "./screens/photos/photos";
import { UploadLinksScreen } from "./screens/photos/upload-links";
import { TodosScreen } from "./screens/todos/todos";
import { MealsScreen } from "./screens/meals/meals";
import { CountdownsScreen } from "./screens/countdowns/countdowns";
import { DisplaysScreen } from "./screens/displays/displays";
import { FeedsScreen } from "./screens/feeds/feeds";
import { ImportsScreen } from "./screens/imports/imports";
import { BudgetScreen } from "./screens/budget/budget";
import { MoreScreen } from "./screens/more";
import { PULL_SHIFT_CLASS, PullToRefresh } from "./pull-refresh";
import { HeaderWeather } from "./screens/weather/header-weather";
import { ReleaseAvailable } from "./screens/integrations/update-check";
import { PasswordScreen } from "./screens/password";
import { KeysWarning } from "./screens/keys/keys-warning";
import { StorageWarning } from "./screens/storage/storage";
import { HomeScreen } from "./screens/home/home";
import { ChoresScreen } from "./screens/chores/chores";
import { RewardsScreen } from "./screens/rewards/rewards";

/**
 * Something a host puts in the app's top bar beside the sidebar's button, in the bar's own flow: the browser demo's
 * strip (#1389). Nothing by default.
 */
export const TopBarExtraContext = createContext<ReactNode>(null);

/** The companion app, with its providers. */
export function AppShell() {
  return (
    <AppProviders>
      <Suspense fallback={null}>
        <SignedInApp />
      </Suspense>
    </AppProviders>
  );
}

/**
 * Loads the signed-in person, then the app; sends a session that has gone back to /login.
 *
 * Side effects: once the server says the session is over, clears the offline cache and its waiting writes before
 * leaving, as signing out does.
 */
function SignedInApp() {
  const t = useTranslations("app");
  const me = useMe();
  const { waiting } = useWriteQueue();
  const client = useQueryClient();
  const signedOut = me.error instanceof ApiError && me.error.problem.status === 401;
  // Whether `/me` came from the server during this page load, which the welcome waits for (SET-6), so a stale offline
  // cache never opens it after the person finished elsewhere, and offline it never opens by itself. It's read here
  // because this component mounts with the page, before the first fetch: `isFetchedAfterMount` counts from when its
  // observer was made, and an observer in AppFrame, which renders only once there is data, would read false after a
  // first fetch that finished before it. `fetchedSince` also leaves out the offline cache's restore (onboarding.ts).
  const [mountedAt] = useState(() => nowInstant().epochMilliseconds);
  const meConfirmed = fetchedSince(me, mountedAt);
  // Leaves once, whatever the queue does meanwhile.
  const leavingRef = useRef(false);

  useEffect(() => {
    if (!signedOut || leavingRef.current) return;
    leavingRef.current = true;
    // The server ended the session: it expired, the member was deactivated or their login reset, or they changed
    // their password elsewhere. The household's data mustn't stay in this browser after it (ASVS 14.3.1, #920), and the
    // writes still waiting were the session's, which the server won't take now: /login says so. A full navigation,
    // not a pushState: /login is a server-rendered page outside the app.
    // Memory first, queries and waiting writes alike, so a save the persister throttled can't write them back.
    const unsaved = waiting > 0;
    client.clear();
    void clearOfflineCache().finally(() => {
      // In the mobile app there's no /login: the app asks for the password again (host.ts).
      const host = lanternHost();
      if (host === null) window.location.assign(unsaved ? "/login?unsaved=1" : "/login");
      else host.refused(unsaved);
    });
  }, [signedOut, waiting, client]);

  if (me.data?.passwordChangeRequired === true) {
    // Signed in with a password the operator's CLI generated: nothing else works until they choose their own (#909).
    return (
      <main className="flex min-h-dvh justify-center bg-bg px-4 pt-16 text-text">
        <PasswordScreen required />
      </main>
    );
  }
  if (me.data !== undefined) {
    // The writes queued in the app are stamped as this person's (DSP-8).
    return (
      <OfflineOwner value={`user:${me.data.user.id}`}>
        <HouseholdIntl>
          <AppFrame me={me.data} meConfirmed={meConfirmed} />
        </HouseholdIntl>
      </OfflineOwner>
    );
  }
  if (me.isPending || signedOut) {
    return <AppLoading label={t("loading")} />;
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg px-4 text-text">
      <p className="text-body" role="alert">
        {t("unavailable")}
      </p>
      <Button
        variant="outline"
        onClick={() => {
          void me.refetch();
        }}
      >
        {t("retry")}
      </Button>
    </main>
  );
}

/**
 * What shows while the app starts: the Lantern mark with its flame flickering, faded in after a moment so a quick start
 * never flashes it (`app-loading` in globals.css), with its words for screen readers alone.
 *
 * @param props - What a screen reader says.
 * @param props.label - "Loading…", translated.
 */
function AppLoading({ label }: { readonly label: string }) {
  return (
    // data-booting: the boot loader stays over it, so the flicker carries on unbroken (components/boot-loader.tsx).
    <main data-booting className="app-loading flex min-h-dvh items-center justify-center bg-bg">
      <LanternMark size={72} />
      <p className="sr-only" role="status">
        {label}
      </p>
    </main>
  );
}

/**
 * The keyed wrapper each screen mounts in: it fades in as it opens (#1182), unless a phone's transition brought it,
 * whose slide or crossfade already shows it arriving.
 *
 * @param props - The wrapper's classes and the screen.
 * @param props.className - Its layout.
 * @param props.children - The screen.
 */
function ScreenWrapper({
  className,
  children,
}: {
  readonly className: string;
  readonly children: ReactNode;
}) {
  // NOTE: decided once, as the screen mounts. The stylesheet used to turn the fade off only while a transition ran, so
  // it started over when the transition ended: the screen flashed and dropped half a rem as it rose again (#1641).
  const [fades] = useState(() => !screenMotionRunning());
  return <div className={cn(className, fades && SCREEN_ENTER_CLASS)}>{children}</div>;
}

/** What the frame is given by {@link SignedInApp}. */
interface AppFrameProps {
  /** The signed-in person. */
  readonly me: MeResponse;
  /**
   * Whether `me` came from the server during this page load, not from the offline cache alone: the welcome opens, and
   * Home's Getting started card shows, only then (SET-6, SET-7). Read in SignedInApp, which mounts with the page.
   */
  readonly meConfirmed: boolean;
}

/**
 * The frame around the active screen: the sidebar, and beside it a top bar with the sidebar's trigger and the screen.
 * Desktop first (docs/decisions/141-desktop-sidebar.md): the sidebar stays open from md up; a phone opens it as a
 * sheet from the top bar.
 */
function AppFrame({ me, meConfirmed }: AppFrameProps) {
  const t = useTranslations("app.sidebar");
  // A new build is offered, not forced: the top bar says so until the person reloads (DSP-9).
  const [newBuild, onBuild] = useNewBuild();
  useChangeStream({ onBuild });
  // The offline cache is this person's (DSP-8); one left by someone else is thrown away.
  const client = useQueryClient();
  const owner = `user:${me.user.id}`;
  useEffect(() => {
    void claimOfflineCache(owner, () => {
      forgetLastOwner(client, queryKeys.me);
    });
  }, [owner, client]);
  useHouseholdTheme();
  usePinnedPage();
  // The contributor's app is Photos alone, read only (APP-5): nothing else of the household's is theirs to read.
  const photosOnly = me.member?.role === "contributor";
  // Every list and the stores they're shown for stay in the offline cache, so Lists and To-dos work with no signal
  // (LST-7); the contributor sees none.
  const readsLists = !photosOnly;
  useListBoard(readsLists);
  useProducts(readsLists);
  useStores(readsLists);
  // This week's meals and recipes too, so the planner and cook mode open with no signal, and today's chores (DSP-8).
  const household = useHousehold();
  useMealWarmup(household.data, { thumbnails: false, enabled: readsLists });
  useChoreWarmup(household.data?.timezone ?? "UTC", readsLists);
  const route = useAppRoute();
  // Usage and error reports (TEL-2): a screen whenever the route changes, while the household sends them.
  useReporting("app", route);
  const path = usePath();
  const screen = screenKey(path);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Where the screens' fixed controls render, outside the wrapper a pull moves (FixedLayer, #1789); set once it mounts.
  const [fixedLayer, setFixedLayer] = useState<HTMLDivElement | null>(null);
  // A new screen starts at the top (#1182): the scroll is the screen's frame's, which stays mounted across screens, so
  // it would otherwise keep the last screen's place. An item picked within a screen, or a change of query (a week
  // paged, a filter), keeps it.
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [screen]);
  // A phone's screen transition waits for the next screen to render, which this says once it has, after the scroll
  // above went back to the top; the browser's Back and Forward slide too (screen-motion.ts).
  useScreenShown(path);
  usePopMotion();
  // This device's choice of the screens' fade, on <html> before the first screen paints, so turned off it never starts.
  const transitions = useScreenTransitions();
  useLayoutEffect(() => {
    applyScreenTransitions(transitions);
    return () => {
      applyScreenTransitions(true);
    };
  }, [transitions]);
  const appT = useTranslations("app");
  const tabs = useTranslations("app.tabs");
  const settingsT = useTranslations("app.settings");
  const topBarExtra = use(TopBarExtraContext);
  // The tab names the section, and a page under it puts its own heading in front (useDocumentTitle, #1401). The
  // Settings pages live under More's address but are the sidebar's Settings, so that's their section.
  const inSettings = route.tab === "more" && route.view[0] === "settings";
  useSectionTitle(
    inSettings ? settingsT("title") : route.tab === "more" ? tabs("more") : t(route.tab),
  );
  // The contributor's sidebar has Photos alone, and any other address, `/app` itself too, goes there, but for More's
  // own pages: More is the person's own, not the household's (APP-5).
  const elsewhere = photosOnly && !contributorMayOpen(route);
  // The products and the stores shape every later add and every shop, so only adults and admins see their pages
  // (docs/decisions/420-products-page.md, 452-stores-page.md).
  // The Grocery aisles page's address leads there now that products hold the categories (#445).
  const manages = me.member?.role === "admin" || me.member?.role === "adult";
  const onAisles = route.tab === "lists" && route.view[0] === "aisles";
  const onProducts = route.tab === "lists" && route.view[0] === "products";
  const onStores = route.tab === "lists" && route.view[0] === "stores";
  const adultsBlocked = (onAisles || onProducts || onStores) && readsLists && !manages;
  // A mistyped address, such as `/app/nonsense`, names no screen: Home's own replaces it, with a word that the page
  // doesn't exist, rather than Home showing under an address that looks real (#1407). Checked first, so the
  // contributor's then goes on to Photos.
  const unknown = isUnknownAppPath(path);
  useEffect(() => {
    if (unknown) {
      // The id keeps one toast, should the effect run again before the address changes.
      toast(appT("notFound"), { id: "unknown-address" });
      navigate(appPath("home"), { replace: true });
    } else if (elsewhere) navigate(appPath("photos"), { replace: true });
    else if (adultsBlocked) navigate(appPath("lists"), { replace: true });
    else if (onAisles) navigate(appPath("lists", "products"), { replace: true });
  }, [unknown, appT, elsewhere, adultsBlocked, onAisles]);

  // Before Home, the calendar was `/app` itself: an address kept from then with the calendar's view in its query (a
  // bookmark, a link) goes on to `/app/calendar` with it (docs/decisions/496-app-home.md).
  const oldCalendar = route.tab === "home" && route.view.length === 0;
  useEffect(() => {
    if (!oldCalendar) return;
    const moved = movedCalendarAddress(window.location.search, appPath("calendar"));
    if (moved !== null) navigate(moved, { replace: true });
  }, [oldCalendar]);

  const { signOut, dialog } = useSignOut();
  // Below md the app has a bottom bar (#1626), and each screen keeps clear of it (data-bottom-bar-room, globals.css);
  // in the iOS app the bar is native, and PhoneBar sets its room itself.
  const phone = useIsMobile();
  const bar = usePhoneBarModel(me, route);
  const cssBar = phone && lanternHost()?.tabBar === undefined;

  return (
    // Pinned to the viewport, so the document itself has no height to scroll: only the screen's frame scrolls.
    // NOTE: as a page the viewport's height (h-dvh), iPadOS Safari still let the document be panned past the shell,
    // by about the on-screen keyboard's height, into an empty band under the sidebar and the screen (#761). Pinned,
    // it can still be left panned after typing, which usePinnedPage undoes (#1139), and a drag where nothing scrolls
    // can't bounce it, since the page has no overscroll (globals.css, #1172).
    // data-app-shell keeps the document itself from widening past the window while the shell is on screen (globals.css).
    <SidebarProvider
      data-app-shell
      // None while the keyboard is up, when the bar hides (#1883).
      data-bottom-bar-room={cssBarRoom(cssBar, bar.keyboard)}
      // app-arrive: the app fades in over the launch's canvas once it's ready (globals.css).
      className="app-arrive fixed inset-0 min-h-0 overflow-hidden"
    >
      <AppSidebar me={me} route={route} onSignOut={signOut} />
      {/* The shell's height and no more: the top bar stays put and each screen scrolls under it, which gives the
          calendar's grids a height to fill (DSP-6). The width is the window's beside the sidebar and no more: as a
          flex item it would otherwise grow to its content's narrowest width, and the Chores board's columns (at least
          260 px each) would widen the whole page instead of scrolling inside the board (#614). */}
      <SidebarInset className="h-full min-h-0 min-w-0 bg-bg text-text">
        {/* The phone app's page draws edge to edge (viewport-fit=cover, layout.bundle.tsx), so the bar grows by the
            top safe area, keeping its controls clear of the iPhone's Dynamic Island; the inset is zero in a browser. */}
        <header className="box-content flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 pt-[env(safe-area-inset-top)]">
          <SidebarTrigger aria-label={t("toggle")} />
          {topBarExtra}
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <OfflineStatus />
            {newBuild !== null && (
              <UpdateNotice
                text={t("updated")}
                action={t("reload")}
                onReload={() => {
                  window.location.reload();
                }}
              />
            )}
            <ReleaseAvailable isAdmin={me.member?.role === "admin"} />
            <StorageWarning isAdmin={me.member?.role === "admin"} />
            <KeysWarning isAdmin={me.member?.role === "admin"} />
            {/* Countdowns and the weather are the household's, not the contributor's (APP-5). */}
            {!photosOnly && <NextCountdown />}
            {!photosOnly && <HeaderWeather />}
          </div>
        </header>
        {/* The screen's frame, which scrolls. A div, since SidebarInset is already the page's one <main> landmark.
            overscroll-contain: reaching the screen's end doesn't hand the scroll on to the document. A phone's screen
            transition slides the frame as it's drawn, scrolled as it was (data-screen-frame, globals.css), so it paints
            the page's colour itself: see-through, the screen leaving would show through the one sliding in over it,
            then vanish as the transition ends (#1651). */}
        <div
          ref={scrollRef}
          data-screen-frame
          // The foot's room is the spacer after the screen, not padding here (below). The scroll bar's gutter is kept
          // whether it shows or not, so a screen's width never moves as it comes and goes, which could flip Home's
          // grid at its 48rem threshold back and forth (#1824).
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-bg px-4 pt-3 [scrollbar-gutter:stable]"
        >
          {/* An admin's one-time question about usage and error reports, until answered (TEL-1). */}
          <ReportsAsk me={me} />
          {/* Every screen but the main ones, Home and the calendar, stays a readable width on a wide window, centred;
              the scroll stays on the frame, so its margins scroll too. Keyed by the screen, so each new one mounts it
              again and fades in (#1182). */}
          <FixedLayerContext value={fixedLayer}>
            <ScreenWrapper
              key={screen}
              className={cn(
                "flex min-h-0 flex-1 flex-col",
                route.tab !== "home" && route.tab !== "calendar" && "mx-auto w-full max-w-7xl",
                // Moved down by a pull to refresh, opening the band its indicator sits in (#1786).
                PULL_SHIFT_CLASS,
              )}
            >
              {elsewhere || unknown ? null : route.tab === "home" ? (
                <HomeScreen surface="app" me={me} meConfirmed={meConfirmed} />
              ) : route.tab === "chores" && route.view[0] !== "rewards" ? (
                <ChoresScreen
                  surface="app"
                  view={route.view}
                  role={me.member?.role}
                  selfId={me.member?.id}
                  canEdit={me.member?.role === "admin" || me.member?.role === "adult"}
                  canDelete={me.member?.role === "admin" || me.member?.role === "adult"}
                />
              ) : route.tab === "chores" ? (
                // Rewards is a page under Chores (#1212).
                <RewardsScreen
                  surface="app"
                  role={me.member?.role}
                  selfId={me.member?.id}
                  canDecide={me.member?.role === "admin" || me.member?.role === "adult"}
                  canEdit={me.member?.role === "admin" || me.member?.role === "adult"}
                  canDelete={me.member?.role === "admin" || me.member?.role === "adult"}
                />
              ) : route.tab === "calendar" ? (
                <CalendarScreen
                  canEdit={me.member?.role === "admin" || me.member?.role === "adult"}
                />
              ) : route.tab === "meals" ? (
                readsLists && (
                  <MealsScreen
                    surface="app"
                    canEdit={me.member?.role === "admin" || me.member?.role === "adult"}
                    // Adding meals to the grocery list is a list write (lists.write): anyone but the contributor.
                    canAddToGroceries={
                      me.member?.role === "admin" ||
                      me.member?.role === "adult" ||
                      me.member?.role === "child"
                    }
                    view={route.view}
                  />
                )
              ) : route.tab === "lists" ? (
                readsLists &&
                (onAisles ? null : onProducts ? (
                  manages && <ProductsScreen backTo={appPath("lists")} />
                ) : onStores ? (
                  manages && <StoresScreen backTo={appPath("lists")} />
                ) : (
                  // lists.write is everyone's but the contributor's (docs/decisions/218-m4-permissions.md).
                  <ListsScreen surface="app" canEdit canManage={manages} view={route.view} />
                ))
              ) : route.tab === "todos" ? (
                // To-dos are list items, so the same rights as Lists: lists.write, and an adult to delete a list (LST-8).
                readsLists && (
                  <TodosScreen
                    surface="app"
                    canEdit
                    canManage={manages}
                    view={route.view}
                    selfId={me.member?.id}
                  />
                )
              ) : route.tab === "photos" ? (
                // Hiding and deleting a photo are records.delete: an adult's or admin's (PHO-4).
                route.view[0] === "links" && manages ? (
                  <UploadLinksScreen />
                ) : (
                  <PhotosScreen surface="app" canDelete={manages} canDecide={manages} />
                )
              ) : route.tab === "countdowns" ? (
                <CountdownsScreen me={me} selected={route.view[0]} />
              ) : route.tab === "feeds" ? (
                <FeedsScreen me={me} selected={route.view[0]} />
              ) : route.tab === "imports" ? (
                <ImportsScreen me={me} view={route.view} />
              ) : route.tab === "budget" ? (
                <BudgetScreen me={me} view={route.view} />
              ) : route.tab === "displays" ? (
                <DisplaysScreen me={me} selected={route.view[0]} />
              ) : (
                <MoreScreen me={me} route={route} />
              )}
              {/* The screen's end: at least the home indicator's safe area on a phone that draws edge to edge, and on a
                phone the bottom bar's room, so the screen's end scrolls clear of it; nothing while the keyboard is up, so the screen
                runs to its edge (screenEndClass, #1886). NOTE: inside this wrapper, after
                the screen, rather than after the wrapper or as the frame's padding: the wrapper is held to the
                frame's height (min-h-0), so a screen taller than the frame, like Home, spills past it, and room after
                the wrapper sat under the spilled screen instead of after it, which ran under the bar (#1636). */}
              <div aria-hidden className={cn(screenEndClass(bar.keyboard), "shrink-0")} />
            </ScreenWrapper>
          </FixedLayerContext>
        </div>
        {/* Pull down to refresh over the frame, on a phone (APP-2). */}
        <PullToRefresh frameRef={scrollRef} newBuild={newBuild} />
        {/* The screens' fixed controls, the floating add buttons among them, outside the wrapper a pull moves, so they
            stay put while the content moves under them (FixedLayer, #1789). It has no box of its own. */}
        <div ref={setFixedLayer} data-fixed-layer className="contents" />
      </SidebarInset>
      <PhoneBar model={bar} phone={phone} />
      {dialog}
      {/* The first run's welcome (SET-6), which opens by itself only on the person's home screen. */}
      <Onboarding me={me} meConfirmed={meConfirmed} route={route} />
      {/* What's new after an upgrade (OPS-8), once per device, never over the welcome. */}
      <WhatsNew me={me} meConfirmed={meConfirmed} />
    </SidebarProvider>
  );
}

/** The nearest countdown in the top bar (CAL-10), opening the Countdowns page; nothing when there is none. */
function NextCountdown() {
  const [next] = useHeaderCountdowns({ display: false, memberIds: null });
  const text = useCountdownText();
  if (next === undefined) return null;
  return (
    <CountdownChip
      emoji={next.emoji}
      text={text(next)}
      onClick={() => {
        navigate(appPath("countdowns"));
      }}
    />
  );
}
