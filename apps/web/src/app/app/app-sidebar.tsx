// app-sidebar.tsx: the desktop app's navigation (docs/decisions/141-desktop-sidebar.md).

// Lantern's mark and the household at the top; Home, Calendar, Chores (with Rewards under it, #1212), Meals, Lists,
// To-dos, Photos, Countdowns, Import with AI (while AI is on), and Calendar feeds (the contributor's is Photos alone,
// APP-5); for admins, Displays and the Settings pages; and the person at the foot with a theme submenu, More, and
// sign-out, over the running build. shadcn's Sidebar collapses it to icons and is a sheet on a phone.
"use client";

import type { MeResponse } from "@app/shared";
import {
  CalendarDaysIcon,
  ChevronsUpDownIcon,
  ClipboardCheckIcon,
  DatabaseBackupIcon,
  EllipsisIcon,
  HardDriveIcon,
  HourglassIcon,
  HouseIcon,
  LayoutDashboardIcon,
  Link2Icon,
  ListChecksIcon,
  LogOutIcon,
  MailIcon,
  PaletteIcon,
  PackageIcon,
  StoreIcon,
  UtensilsIcon,
  MonitorIcon,
  PlugIcon,
  RssIcon,
  SettingsIcon,
  SparklesIcon,
  SquareCheckBigIcon,
  ImagesIcon,
  UsersIcon,
  WalletIcon,
  WandSparklesIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { AppearancePicker } from "@/components/appearance-picker";
import { LanternMark } from "@/components/lantern-mark";
import { MemberAvatar } from "@/components/member-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuBadge,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { tabName, type TabBadge } from "@/components/tab-bar";
import { buildStamp } from "@/lib/build";
import { useAiStatus, useHousehold, usePointsOn, useRedemptions } from "@/lib/queries";
import { readThemeMode, subscribeThemeMode, type ThemeMode } from "@/theme/theme";
import { useBudgetOn, usePlanOffers } from "@/lib/plan";
import { appPath, navigate, type AppRoute } from "./router";

/** The mark on the brand's tile: the page's colour for its body, the tile showing through the window. */
const ON_TILE = {
  body: "var(--bg)",
  window: "var(--lantern)",
  flame: "var(--lantern-flame)",
} as const;

export interface AppSidebarProps {
  readonly me: MeResponse;
  readonly route: AppRoute;
  /** Ends the session; the shell owns it, since it also leaves the app. */
  readonly onSignOut: () => void;
}

/** The sidebar. Its entries are real links, so a modified click still opens a tab; a plain one moves the app. */
export function AppSidebar({ me, route, onSignOut }: AppSidebarProps) {
  const t = useTranslations("app.sidebar");
  const settings = useTranslations("app.settings");
  const household = useHousehold();
  const admin = me.member?.role === "admin";
  // The contributor's app is Photos alone (APP-5).
  const photosOnly = me.member?.role === "contributor";
  // With points switched off (RWD-8) there are no reward requests to wait on, so Chores shows no badge.
  const pointsOn = usePointsOn();
  // The reward requests waiting for an answer, as a badge on Chores, where Rewards is, for those who give one (RWD-4's
  // in-app badge, #1212).
  const decides = me.member?.role === "admin" || me.member?.role === "adult";
  // Import with AI shows only while AI is on (AI-1): with None, no AI anywhere.
  const aiOn = useAiStatus(decides).data?.enabled === true;
  // The budget is adults' and admins' alone, and shows only while an admin has it on and the plan offers it (BUD-1,
  // HOST-1); photos too only in the plan, though the contributor keeps Photos, their one screen, to say so.
  const budgetOn = useBudgetOn();
  const photosOn = usePlanOffers("photos");
  const waiting = useRedemptions("requested", pointsOn && decides).data?.length ?? 0;
  const rewardsT = useTranslations("rewards");
  const [section, page] = route.view;
  const inSettings = route.tab === "more" && section === "settings";
  // Settings pages, each at /app/more/settings/<key> unless it has an `href` of its own.
  const pages: { key: string; icon: ReactNode; label: string; href?: string; active?: boolean }[] =
    [
      { key: "household", icon: <HouseIcon />, label: settings("household") },
      { key: "family", icon: <UsersIcon />, label: settings("family") },
      { key: "calendars", icon: <CalendarDaysIcon />, label: settings("calendars") },
      { key: "rules", icon: <WandSparklesIcon />, label: settings("rules") },
      {
        key: "products",
        icon: <PackageIcon />,
        label: settings("products"),
        href: appPath("lists", "products"),
        active: route.tab === "lists" && route.view[0] === "products",
      },
      {
        key: "stores",
        icon: <StoreIcon />,
        label: settings("stores"),
        href: appPath("lists", "stores"),
        active: route.tab === "lists" && route.view[0] === "stores",
      },
      { key: "integrations", icon: <PlugIcon />, label: settings("integrations") },
      { key: "inbox", icon: <MailIcon />, label: settings("inbox") },
      { key: "links", icon: <Link2Icon />, label: settings("links") },
      { key: "ai", icon: <SparklesIcon />, label: settings("ai") },
      { key: "backups", icon: <DatabaseBackupIcon />, label: settings("backups") },
      { key: "storage", icon: <HardDriveIcon />, label: settings("storage") },
    ];
  // Products and Stores live under Lists' address, but for an admin the Settings entry is their page: exactly one entry
  // is current (#1401).
  const settingsClaim = admin && pages.some((entry) => entry.active === true);
  return (
    <Sidebar collapsible="icon">
      {/* The household's name is in the landmark too, so no content sits outside one (WCAG 1.3.1, axe's region rule);
          the person menu below is a button, which needs none. */}
      <nav aria-label={t("label")} className="contents">
        {/* On a phone the sidebar is a sheet from the screen's edge: clear of the Dynamic Island and the home
            indicator, where the phone app draws edge to edge; shadcn's own padding everywhere else. */}
        <SidebarHeader className="pt-[max(0.5rem,env(safe-area-inset-top))]">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<div />} className="hover:bg-transparent">
                {/* Lantern's mark on its own teal (docs/decisions/337-brand.md): the app's logo beside the household,
                    a 28 px mark on a 40 px tile, and 22 on 32 in the collapsed rail, whose buttons are 32 px. NOTE: the
                    menu button sizes every SVG inside it to 16 px, which the mark's own size can only beat as
                    important; it had been 16 px all along (#617). */}
                <span
                  aria-hidden
                  className="flex aspect-square size-10 shrink-0 items-center justify-center rounded-lg bg-lantern group-data-[collapsible=icon]:size-8"
                >
                  <LanternMark
                    size={28}
                    colors={ON_TILE}
                    className="size-7! group-data-[collapsible=icon]:size-[22px]!"
                  />
                </span>
                <span className="truncate text-base font-semibold">
                  {household.data?.name ?? t("product")}
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        {/* overscroll-contain: reaching the list's end doesn't hand the drag on to the page, as the screen's frame's
            doesn't (#1172). */}
        <SidebarContent className="overscroll-contain">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {!photosOnly && (
                  <Entry
                    href={appPath("home")}
                    icon={<LayoutDashboardIcon />}
                    label={t("home")}
                    active={route.tab === "home"}
                  />
                )}
                {!photosOnly && (
                  <Entry
                    href={appPath("calendar")}
                    icon={<CalendarDaysIcon />}
                    label={t("calendar")}
                    active={route.tab === "calendar"}
                  />
                )}
                {!photosOnly && (
                  <Entry
                    href={appPath("chores")}
                    icon={<ClipboardCheckIcon />}
                    label={t("chores")}
                    active={route.tab === "chores"}
                    badge={
                      decides && waiting > 0
                        ? { count: waiting, label: rewardsT("badge", { count: waiting }) }
                        : undefined
                    }
                  />
                )}
                {!photosOnly && (
                  <Entry
                    href={appPath("meals")}
                    icon={<UtensilsIcon />}
                    label={t("meals")}
                    active={route.tab === "meals"}
                  />
                )}
                {!photosOnly && (
                  <Entry
                    href={appPath("lists")}
                    icon={<ListChecksIcon />}
                    label={t("lists")}
                    active={route.tab === "lists" && !settingsClaim}
                  />
                )}
                {!photosOnly && (
                  <Entry
                    href={appPath("todos")}
                    icon={<SquareCheckBigIcon />}
                    label={t("todos")}
                    active={route.tab === "todos"}
                  />
                )}
                {(photosOn || photosOnly) && (
                  <Entry
                    href={appPath("photos")}
                    icon={<ImagesIcon />}
                    label={t("photos")}
                    active={route.tab === "photos"}
                  />
                )}
                {decides && budgetOn && (
                  <Entry
                    href={appPath("budget")}
                    icon={<WalletIcon />}
                    label={t("budget")}
                    active={route.tab === "budget"}
                  />
                )}
                {!photosOnly && (
                  <Entry
                    href={appPath("countdowns")}
                    icon={<HourglassIcon />}
                    label={t("countdowns")}
                    active={route.tab === "countdowns"}
                  />
                )}
                {decides && aiOn && (
                  <Entry
                    href={appPath("imports")}
                    icon={<SparklesIcon />}
                    label={t("imports")}
                    active={route.tab === "imports"}
                  />
                )}
                {(admin || me.member?.role === "adult") && (
                  <Entry
                    href={appPath("feeds")}
                    icon={<RssIcon />}
                    label={t("feeds")}
                    active={route.tab === "feeds"}
                  />
                )}
                {admin && (
                  <Entry
                    href={appPath("displays")}
                    icon={<MonitorIcon />}
                    label={t("displays")}
                    active={route.tab === "displays"}
                  />
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {admin && (
            <SidebarGroup>
              <SidebarGroupLabel>{settings("title")}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Entry
                    href={appPath("more", "settings")}
                    icon={<SettingsIcon />}
                    label={t("allSettings")}
                    active={inSettings && page === undefined}
                  />
                  {pages.map((entry) => (
                    <Entry
                      key={entry.key}
                      href={entry.href ?? appPath("more", "settings", entry.key)}
                      icon={entry.icon}
                      label={entry.label}
                      active={entry.active ?? (inSettings && page === entry.key)}
                    />
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarContent>
      </nav>
      <SidebarFooter className="pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <PersonMenu me={me} onSignOut={onSignOut} />
        <BuildLine />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** One entry: a link that moves the app, marked while its page is open, and closes the phone's sheet. */
function Entry({
  href,
  icon,
  label,
  active,
  badge,
}: {
  readonly href: string;
  readonly icon: ReactNode;
  readonly label: string;
  readonly active: boolean;
  readonly badge?: TabBadge;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        tooltip={label}
        render={
          <a
            href={href}
            aria-current={active ? "page" : undefined}
            aria-label={tabName(label, badge)}
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              // A modified click (a new tab) keeps the browser's own behaviour.
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              // From the phone's sheet, which closes over the screen, without a screen transition.
              navigate(href, { motion: "plain" });
              if (isMobile) setOpenMobile(false);
            }}
          />
        }
      >
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
      {badge !== undefined && (
        <SidebarMenuBadge aria-hidden className="bg-member-coral-ink text-member-coral-fill">
          {badge.count > 9 ? "9+" : badge.count}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}

/**
 * The build this page runs, at the sidebar's very foot (#1526): the release or branch and the short commit, as text
 * that can be copied into a bug report. A `footer` outside the navigation, so it sits in a landmark (contentinfo). It
 * shows in the phone's sheet with the rest, and is hidden while the desktop sidebar is icons alone.
 */
function BuildLine() {
  const t = useTranslations("app.sidebar.build");
  const stamp = buildStamp();
  let text: string;
  if (stamp.kind === "local") text = t("local");
  else if (stamp.kind === "branch") {
    text =
      stamp.branch === null
        ? t("commit", { commit: stamp.commit })
        : t("branch", { branch: stamp.branch, commit: stamp.commit });
  } else {
    text =
      stamp.commit === null
        ? t("version", { version: stamp.version })
        : t("release", { version: stamp.version, commit: stamp.commit });
  }
  return (
    <footer className="truncate px-2 text-caption text-text-muted group-data-[collapsible=icon]:hidden">
      {text}
    </footer>
  );
}

/** The person at the sidebar's foot: who is signed in, this device's appearance, the way to More, and sign-out. */
function PersonMenu({
  me,
  onSignOut,
}: {
  readonly me: MeResponse;
  readonly onSignOut: () => void;
}) {
  const t = useTranslations("app.sidebar");
  const more = useTranslations("app.more");
  const roles = useTranslations("app.roles");
  const themeNames = useTranslations("app.themeNames");
  // The stored choice, followed as it changes, here, in More → Appearance, or in another tab.
  const mode = useSyncExternalStore(subscribeThemeMode, readThemeMode, () => "auto" as const);
  const themeName = (choice: ThemeMode) =>
    choice === "auto" ? more("appearanceModes.auto") : themeNames(choice);
  const { member } = me;
  const name = member?.name ?? me.user.name;
  const { isMobile, setOpenMobile } = useSidebar();
  const [themeOpen, setThemeOpen] = useState(false);
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton size="lg" aria-label={t("person", { name })} data-person-menu />
            }
          >
            {member !== null && (
              <MemberAvatar
                name={member.name}
                color={member.color}
                emoji={member.avatarEmoji}
                buddy={member.buddyId ?? null}
                photoUrl={member.avatarUrl}
                size="sm"
              />
            )}
            <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
              <span className="truncate font-medium">{name}</span>
              <span className="truncate text-xs text-text-muted">
                {member === null ? me.user.email : roles(member.role)}
              </span>
            </span>
            <ChevronsUpDownIcon className="ml-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-56">
            {/* The themes open in a sheet of their own, each drawn in its colours, rather than a list of names (#1688). */}
            <DropdownMenuItem
              onClick={() => {
                setThemeOpen(true);
              }}
            >
              <PaletteIcon />
              {t("theme")}
              <span className="ml-auto pl-3 text-text-muted">{themeName(mode)}</span>
            </DropdownMenuItem>
            {/* More is where a person's own settings live (notifications, password, buddy, phones); this is its way in. */}
            <DropdownMenuItem
              onClick={() => {
                // As a sidebar entry does, so the phone's sheet doesn't stay open over More.
                if (isMobile) setOpenMobile(false);
                navigate(appPath("more"), { motion: "plain" });
              }}
            >
              <EllipsisIcon />
              {more("title")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSignOut}>
              <LogOutIcon />
              {more("signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ThemeSheet open={themeOpen} onOpenChange={setThemeOpen} modeName={themeName} />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/**
 * The themes as the person menu opens them: More → Appearance's tiles, each a preview in that theme's own colours,
 * applied as tapped, in a drawer from the bottom on a phone and a dialog from md up (#1688). It stays open, so another
 * can be tried; closing it hands the focus back to the person menu's button, since the menu item that opened it has
 * gone.
 *
 * @param props - Whether it's open, and each theme's name.
 * @param props.open - Whether it's open.
 * @param props.onOpenChange - Called to open or close it.
 * @param props.modeName - A theme's name, as the menu shows it.
 * Side effects: a tap stores and applies that theme on this device (`setThemeMode`, through `AppearancePicker`).
 */
function ThemeSheet({
  open,
  onOpenChange,
  modeName,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly modeName: (mode: ThemeMode) => string;
}) {
  const t = useTranslations("app.sidebar");
  const more = useTranslations("app.more");
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      finalFocus={() => document.querySelector<HTMLElement>("[data-person-menu]") ?? true}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{t("theme")}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{more("appearanceDescription")}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody>
        <AppearancePicker label={t("theme")} modeName={modeName} legendHidden />
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
