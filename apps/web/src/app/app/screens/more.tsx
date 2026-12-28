// more.tsx: the More tab (SPEC Section 8.11): who is signed in, the bottom bar, notifications, the password, phones,
// Settings, What's new, the first run again, Report a bug, and sign-out; and Settings' drill-down (Section 8.10).

// Family lives in family/.

"use client";

import type { MeResponse, Member } from "@app/shared";
import {
  BellIcon,
  BugIcon,
  CalendarDaysIcon,
  DatabaseBackupIcon,
  GiftIcon,
  HandIcon,
  HardDriveIcon,
  HouseIcon,
  KeyRoundIcon,
  Link2Icon,
  ListChecksIcon,
  MailIcon,
  MonitorIcon,
  PanelBottomIcon,
  PlugIcon,
  PackageIcon,
  SmartphoneIcon,
  SparklesIcon,
  StoreIcon,
  UsersIcon,
  WandSparklesIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { MemberAvatar } from "@/components/member-avatar";
import { AppearancePicker } from "@/components/appearance-picker";
import { BuddyPicker } from "@/components/buddy-picker";
import { PicturePicker, type PictureValue } from "@/components/photos/picture-picker";
import { NavList, NavRow } from "@/components/nav-row";
import { SettingsSection } from "@/components/settings-section";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useSetOnboarding } from "@/lib/onboarding";
import { setScreenTransitions, useScreenTransitions } from "@/lib/screen-transitions";
import { PAGE_VERSION } from "@/lib/build";
import { feedbackAddress } from "@/lib/feedback";
import { usePlanOffers } from "@/lib/plan";
import { lanternHost } from "@/lib/host";
import { useHousehold } from "@/lib/queries";
import { appPath, navigate, type AppRoute } from "../router";
import { useSignOut } from "../sign-out";
import { ScreenTitle } from "./screen-title";
import { AppsScreen } from "./apps";
import { BottomBarScreen } from "./bottom-bar";
import { CalendarsScreen } from "./calendars/calendars";
import { BackupsScreen } from "./backups/backups";
import { DisplaysScreen } from "./displays/displays";
import { FamilyScreen } from "./family/family";
import { useSetOwnAvatar, useSetOwnBuddy } from "./family/mutations";
import { HouseholdScreen } from "./household/household";
import { IntegrationsScreen } from "./integrations/integrations";
import { LinksScreen } from "./links/links";
import { NotificationsScreen } from "./notifications";
import { PasswordScreen } from "./password";
import { ResetDemo } from "./reset-demo";
import { RulesScreen } from "./rules/rules";
import { StorageScreen } from "./storage/storage";
import { InboxScreen } from "./inbox/inbox";
import { AiScreen } from "./ai/ai";
import { WhatsNewScreen } from "./whats-new";

/**
 * The More tab and its views.
 *
 * @param props - The signed-in person and the route.
 * @param props.me - The signed-in person.
 * @param props.route - Where the app is; `view` picks the screen under More.
 */
export function MoreScreen({ me, route }: { readonly me: MeResponse; readonly route: AppRoute }) {
  const [first, second, third] = route.view;
  if (first === "settings") {
    if (second === "household") return <HouseholdScreen me={me} />;
    if (second === "family") return <FamilyScreen me={me} selected={third} />;
    if (second === "calendars") return <CalendarsScreen me={me} selected={third} />;
    if (second === "rules") return <RulesScreen me={me} selected={third} />;
    if (second === "integrations") return <IntegrationsScreen me={me} />;
    if (second === "inbox") return <InboxScreen me={me} />;
    if (second === "links") return <LinksScreen me={me} />;
    if (second === "ai") return <AiScreen me={me} />;
    if (second === "backups") return <BackupsScreen me={me} />;
    if (second === "storage") return <StorageScreen me={me} />;
    if (second === "displays") return <DisplaysScreen me={me} selected={third} />;
    return <SettingsScreen me={me} />;
  }
  if (first === "notifications" && me.member !== null) {
    return <NotificationsScreen memberRole={me.member.role} />;
  }
  if (first === "password") return <PasswordScreen />;
  if (first === "apps") return <AppsScreen />;
  // The contributor's bar is Photos and More, with nothing to choose (APP-5).
  if (first === "bottom-bar" && me.member?.role !== "contributor") {
    return <BottomBarScreen me={me} />;
  }
  if (first === "whats-new") return <WhatsNewScreen />;
  return <MoreRoot me={me} />;
}

/** The tab's own screen. */
function MoreRoot({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.more");
  const roles = useTranslations("app.roles");
  const themeNames = useTranslations("app.themeNames");
  const { signOut, signingOut, dialog } = useSignOut();
  const { member } = me;

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-title">{t("title")}</h1>
      <Item variant="outline">
        {member !== null && (
          <ItemMedia>
            <MemberAvatar
              name={member.name}
              color={member.color}
              emoji={member.avatarEmoji}
              buddy={member.buddyId ?? null}
              photoUrl={member.avatarUrl}
              decorative
            />
          </ItemMedia>
        )}
        <ItemContent>
          <ItemTitle className="text-sm">{member?.name ?? me.user.name}</ItemTitle>
          <ItemDescription>{member === null ? me.user.email : roles(member.role)}</ItemDescription>
        </ItemContent>
      </Item>
      <SettingsSection title={t("appearance")} description={t("appearanceDescription")}>
        <AppearancePicker
          label={t("appearance")}
          modeName={(mode) => (mode === "auto" ? t("appearanceModes.auto") : themeNames(mode))}
        />
        <ScreenTransitionsSwitch label={t("screenTransitions")} hint={t("screenTransitionsHint")} />
      </SettingsSection>
      {member !== null && <OwnPictureSection member={member} />}
      {member !== null && <OwnBuddySection member={member} />}
      {member !== null && (
        <NavList aria-label={t("title")}>
          {/* Where the bottom bar shows, below md (#1655); the contributor's has nothing to choose. */}
          {member.role !== "contributor" && (
            <NavRow
              href={appPath("more", "bottom-bar")}
              onNavigate={navigate}
              leading={<PanelBottomIcon aria-hidden />}
              description={t("bottomBarDescription")}
              className="md:hidden"
            >
              {t("bottomBar")}
            </NavRow>
          )}
          {/* The server refuses the contributor's push subscriptions (APP-5), so their More has no Notifications. */}
          {member.role !== "contributor" && (
            <NavRow
              href={appPath("more", "notifications")}
              onNavigate={navigate}
              leading={<BellIcon aria-hidden />}
              description={t("notificationsDescription")}
            >
              {t("notifications")}
            </NavRow>
          )}
          <NavRow
            href={appPath("more", "password")}
            onNavigate={navigate}
            leading={<KeyRoundIcon aria-hidden />}
            description={t("passwordDescription")}
          >
            {t("password")}
          </NavRow>
          <NavRow
            href={appPath("more", "apps")}
            onNavigate={navigate}
            leading={<SmartphoneIcon aria-hidden />}
            description={t("appsDescription")}
          >
            {t("apps")}
          </NavRow>
          {member.role === "admin" && (
            <NavRow
              href={appPath("more", "settings")}
              onNavigate={navigate}
              description={t("settingsDescription")}
            >
              {t("settings")}
            </NavRow>
          )}
          <NavRow
            href={appPath("more", "whats-new")}
            onNavigate={navigate}
            leading={<GiftIcon aria-hidden />}
            description={t("whatsNewDescription")}
          >
            {t("whatsNew")}
          </NavRow>
          <FirstRunRow contributor={member.role === "contributor"} />
          <ReportBugRow />
        </NavList>
      )}
      <Button variant="outline" disabled={signingOut} onClick={signOut}>
        {signingOut ? t("signingOut") : t("signOut")}
      </Button>
      {dialog}
    </section>
  );
}

/**
 * The way back to the first run (SET-6, SET-7), however it ended: Getting started, or for the contributor, who has no
 * first steps, Welcome. It writes `welcome` and goes to the person's home screen, where the welcome opens as it did the
 * first time. A button, not a link: it changes the person's stage, which opening Home in a new tab wouldn't.
 *
 * Side effects: writes the stage through `useSetOnboarding` (`PUT /me/onboarding`) and navigates.
 *
 * @param props - Whose row it is.
 * @param props.contributor - Whether the person is the contributor, whose home screen is Photos.
 * @returns The row.
 */
function FirstRunRow({ contributor }: { readonly contributor: boolean }) {
  const t = useTranslations("app.more");
  const setOnboarding = useSetOnboarding();
  return (
    <NavRow
      leading={contributor ? <HandIcon aria-hidden /> : <ListChecksIcon aria-hidden />}
      description={t(contributor ? "welcomeDescription" : "gettingStartedDescription")}
      onClick={() => {
        setOnboarding("welcome");
        navigate(appPath(contributor ? "photos" : "home"));
      }}
    >
      {t(contributor ? "welcome" : "gettingStarted")}
    </NavRow>
  );
}

/**
 * Report a bug (FB-4), for everyone signed in: the household's feedback form (`APP_FEEDBACK_URL`, Lantern Home's by
 * default, and for a server from before FB-4, which sends none) with this page's version and `surface=app`, opened in
 * a new tab, or the phone's browser inside the app. Nothing while an install sets the form empty, or before the
 * household loads.
 *
 * @returns The row, or nothing.
 */
function ReportBugRow() {
  const t = useTranslations("app.more");
  const household = useHousehold().data;
  // Decided once the household is here: its address missing then means a server from before FB-4, not "still loading",
  // so the row never flashes in while it loads.
  const address =
    household === undefined ? null : feedbackAddress(household.feedbackUrl, PAGE_VERSION, "app");
  if (address === null) return null;
  return (
    <NavRow
      href={address}
      external
      leading={<BugIcon aria-hidden />}
      description={t("reportBugDescription")}
    >
      {t("reportBug")}
    </NavRow>
  );
}

/** Settings: the list of categories, a single column on phones. */
function SettingsScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.settings");
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={appPath("more")} backLabel={t("back")} />
      {me.member?.role === "admin" ? (
        <NavList aria-label={t("title")}>
          <NavRow
            href={appPath("more", "settings", "household")}
            onNavigate={navigate}
            leading={<HouseIcon aria-hidden />}
            description={t("householdDescription")}
          >
            {t("household")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "family")}
            onNavigate={navigate}
            leading={<UsersIcon aria-hidden />}
            description={t("familyDescription")}
          >
            {t("family")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "calendars")}
            onNavigate={navigate}
            leading={<CalendarDaysIcon aria-hidden />}
            description={t("calendarsDescription")}
          >
            {t("calendars")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "rules")}
            onNavigate={navigate}
            leading={<WandSparklesIcon aria-hidden />}
            description={t("rulesDescription")}
          >
            {t("rules")}
          </NavRow>
          <NavRow
            href={appPath("lists", "products")}
            onNavigate={navigate}
            leading={<PackageIcon aria-hidden />}
            description={t("productsDescription")}
          >
            {t("products")}
          </NavRow>
          <NavRow
            href={appPath("lists", "stores")}
            onNavigate={navigate}
            leading={<StoreIcon aria-hidden />}
            description={t("storesDescription")}
          >
            {t("stores")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "integrations")}
            onNavigate={navigate}
            leading={<PlugIcon aria-hidden />}
            description={t("integrationsDescription")}
          >
            {t("integrations")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "inbox")}
            onNavigate={navigate}
            leading={<MailIcon aria-hidden />}
            description={t("inboxDescription")}
          >
            {t("inbox")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "links")}
            onNavigate={navigate}
            leading={<Link2Icon aria-hidden />}
            description={t("linksDescription")}
          >
            {t("links")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "ai")}
            onNavigate={navigate}
            leading={<SparklesIcon aria-hidden />}
            description={t("aiDescription")}
          >
            {t("ai")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "backups")}
            onNavigate={navigate}
            leading={<DatabaseBackupIcon aria-hidden />}
            description={t("backupsDescription")}
          >
            {t("backups")}
          </NavRow>
          <NavRow
            href={appPath("more", "settings", "storage")}
            onNavigate={navigate}
            leading={<HardDriveIcon aria-hidden />}
            description={t("storageDescription")}
          >
            {t("storage")}
          </NavRow>
          <NavRow
            href={appPath("displays")}
            onNavigate={navigate}
            leading={<MonitorIcon aria-hidden />}
            description={t("displaysDescription")}
          >
            {t("displays")}
          </NavRow>
        </NavList>
      ) : (
        <p className="text-body text-text-muted">{t("adminOnly")}</p>
      )}
      {me.member?.role === "admin" && (
        // OPS-1: everything the household has, as a zip; a plain download, so the browser handles the file.
        <SettingsSection title={t("export.title")} description={t("export.description")}>
          {/* A plain download can't carry the phone app's token, and the browser demo leaves the export out (#1399):
              where a host stands in for the browser, the section says where it works instead. */}
          {lanternHost() === null ? (
            <Button
              variant="outline"
              nativeButton={false}
              render={
                // eslint-disable-next-line jsx-a11y-x/anchor-has-content -- the button puts its label in the link
                <a href="/api/v1/export" download />
              }
            >
              {t("export.download")}
            </Button>
          ) : (
            <p className="text-body text-text-muted">{t("export.elsewhere")}</p>
          )}
        </SettingsSection>
      )}
      {me.member?.role === "admin" && me.environment !== "prod" && <ResetDemo />}
    </section>
  );
}

/**
 * This device's switch for the screens' fade (#1182), kept in this browser and applied at once.
 *
 * @param props - The switch's words.
 * @param props.label - Its name.
 * @param props.hint - What it does.
 */
function ScreenTransitionsSwitch({
  label,
  hint,
}: {
  readonly label: string;
  readonly hint: string;
}) {
  const on = useScreenTransitions();
  const id = useId();
  return (
    <div className="flex min-h-8 w-full items-center justify-between gap-4">
      <div className="flex flex-col">
        <span id={id} className="text-body font-semibold">
          {label}
        </span>
        <span className="text-caption text-text-muted">{hint}</span>
      </div>
      <Switch aria-labelledby={id} checked={on} onCheckedChange={setScreenTransitions} />
    </div>
  );
}

/**
 * The signed-in member's own photo avatar (PHO-1): a photo they upload, or one from Photos where the plan has photos,
 * saved as it changes, online only. While it saves, the picture sent shows; a failure says so and keeps the one they
 * had. A photo shows before the buddy, wherever the member's picture appears.
 *
 * @param props - Whose picture.
 * @param props.member - The signed-in member.
 */
function OwnPictureSection({ member }: { readonly member: Member }) {
  const t = useTranslations("app.more");
  const save = useSetOwnAvatar();
  const library = usePlanOffers("photos");
  const [sent, setSent] = useState<PictureValue | null>(null);
  const saved = { id: member.avatarPhotoId ?? null, url: member.avatarUrl ?? null };
  return (
    <SettingsSection title={t("picture")} description={t("pictureDescription")}>
      <PicturePicker
        label={t("picture")}
        value={save.isPending && sent !== null ? sent : saved}
        round
        upload
        library={library}
        disabled={save.isPending}
        onChange={(picked) => {
          setSent(picked);
          save.mutate({ photoId: picked.id });
        }}
      />
      {save.isError && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {t("pictureFailed")}
        </p>
      )}
    </SettingsSection>
  );
}

/**
 * The signed-in member's own buddy (THM-3), saved as it changes, online only; a failure says so and keeps the buddy
 * they had.
 *
 * @param props - Whose buddy.
 * @param props.member - The signed-in member.
 */
function OwnBuddySection({ member }: { readonly member: Member }) {
  const t = useTranslations("app.more");
  const save = useSetOwnBuddy();
  return (
    <SettingsSection title={t("buddy")} description={t("buddyDescription")}>
      <BuddyPicker
        label={t("buddy")}
        value={save.isPending ? save.variables.buddyId : (member.buddyId ?? null)}
        color={member.color}
        disabled={save.isPending}
        onChange={(buddyId) => {
          save.mutate({ buddyId });
        }}
      />
      {save.isError && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {t("buddyFailed")}
        </p>
      )}
    </SettingsSection>
  );
}
