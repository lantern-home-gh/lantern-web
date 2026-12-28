// steps.tsx: the screens of the setup wizard: household, location, admin, members, review, and done. Each is a
// controlled form section; the wizard (wizard.tsx) owns the state and the navigation.
"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  SETUP_MEMBERS_MAX,
  apiFetch,
  placesResponseSchema,
  type ReportsStep as ReportsOffer,
  type SetupResponse,
} from "@app/shared";
import { PlaceSearch } from "@/components/place-search";
import { ReportsChoice } from "@/components/reports/reports-choice";
import { SegmentedControl } from "@/components/segmented-control";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { MemberAvatar } from "@/components/member-avatar";
import { useReportsWords } from "@/lib/reports-words";
import { timeZoneOptions } from "./defaults";
import { PersonFields } from "./person-fields";
import {
  canAddMember,
  type ErrorKey,
  type FieldErrors,
  type MemberDraft,
  type WizardState,
} from "./state";

/** What every step receives. */
export interface StepProps {
  readonly state: WizardState;
  readonly errors: FieldErrors;
  readonly update: (patch: Partial<WizardState>) => void;
  /** Today in the household's zone, the latest birthday allowed. */
  readonly today: string;
}

/**
 * Translates error keys for the current step.
 *
 * @returns A function from an error key (or none) to its message (or `undefined`).
 */
function useMessage() {
  const t = useTranslations("setup");
  return (key: ErrorKey | undefined) => (key === undefined ? undefined : t(`errors.${key}`));
}

/**
 * Step 1: the token, unless the setup link handed it over, then the household's name, zone, locale, clock, week start,
 * and units.
 *
 * @param props - The step's state, errors, and update, and whether to ask for the token.
 * @param props.state - The wizard's state.
 * @param props.errors - The fields' errors.
 * @param props.update - Changes the state.
 * @param props.askToken - Whether the token field shows.
 * @returns The step.
 */
export function HouseholdStep({
  state,
  errors,
  update,
  askToken,
}: StepProps & { readonly askToken: boolean }) {
  const t = useTranslations("setup");
  const message = useMessage();
  const { household } = state;
  const set = (patch: Partial<WizardState["household"]>) => {
    update({ household: { ...household, ...patch } });
  };
  return (
    <div className="flex flex-col gap-6">
      {askToken && (
        <TextField
          label={t("fields.token")}
          description={t("fields.tokenHelp")}
          name="token"
          autoComplete="off"
          required
          value={state.token}
          error={message(errors.token)}
          onChange={(event) => {
            update({ token: event.target.value });
          }}
        />
      )}
      <TextField
        label={t("fields.householdName")}
        description={t("fields.householdNameHelp")}
        name="householdName"
        autoComplete="off"
        required
        value={household.name}
        error={message(errors["household.name"])}
        onChange={(event) => {
          set({ name: event.target.value });
        }}
      />
      <SelectField
        label={t("fields.timezone")}
        description={t("fields.timezoneHelp")}
        name="timezone"
        value={household.timezone}
        error={message(errors["household.timezone"])}
        options={timeZoneOptions(household.timezone).map((zone) => ({
          value: zone,
          label: zone.replaceAll("_", " "),
        }))}
        onValueChange={(timezone) => {
          set({ timezone });
        }}
      />
      <TextField
        label={t("fields.locale")}
        description={t("fields.localeHelp")}
        name="locale"
        autoComplete="off"
        required
        value={household.locale}
        error={message(errors["household.locale"])}
        onChange={(event) => {
          set({ locale: event.target.value });
        }}
      />
      {/* Side by side while they fit, wrapping when they don't: three segmented controls overflow equal thirds. */}
      <div className="flex flex-wrap gap-x-8 gap-y-6">
        <Labelled label={t("fields.timeFormat")}>
          <SegmentedControl
            label={t("fields.timeFormat")}
            value={household.timeFormat}
            options={[
              { value: "h12", label: t("timeFormats.h12") },
              { value: "h24", label: t("timeFormats.h24") },
            ]}
            onValueChange={(timeFormat) => {
              set({ timeFormat });
            }}
          />
        </Labelled>
        <Labelled label={t("fields.weekStart")}>
          <SegmentedControl
            label={t("fields.weekStart")}
            value={String(household.weekStart) as "0" | "1" | "6"}
            options={[
              { value: "1", label: t("weekdays.monday") },
              { value: "6", label: t("weekdays.saturday") },
              { value: "0", label: t("weekdays.sunday") },
            ]}
            onValueChange={(weekStart) => {
              set({ weekStart: Number(weekStart) });
            }}
          />
        </Labelled>
        <Labelled label={t("fields.units")}>
          <SegmentedControl
            label={t("fields.units")}
            value={household.units}
            options={[
              { value: "metric", label: t("units.metric") },
              { value: "imperial", label: t("units.imperial") },
            ]}
            onValueChange={(units) => {
              set({ units });
            }}
          />
        </Labelled>
      </div>
    </div>
  );
}

/** Step 2: where the household is, for weather. Entirely optional; place search asks Open-Meteo only on Search (#64). */
export function LocationStep({ state, errors, update }: StepProps) {
  const t = useTranslations("setup");
  const places = useTranslations("places");
  const message = useMessage();
  const { location } = state;
  const set = (patch: Partial<WizardState["location"]>) => {
    update({ location: { ...location, ...patch } });
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="text-body text-text-muted">{t("location.intro")}</p>
      <PlaceSearch
        // The wizard has no session yet: the setup token stands in for one (route: /api/v1/places).
        search={(query) =>
          apiFetch(placesResponseSchema, "/places", {
            query: { query },
            headers: { "x-setup-token": state.token.trim() },
          }).then((response) => response.places)
        }
        onPick={(place) => {
          set({ label: place.label, lat: String(place.lat), lon: String(place.lon) });
        }}
        labels={{
          query: places("query"),
          hint: places("hint"),
          search: places("search"),
          searching: places("searching"),
          results: places("results"),
          empty: places("empty"),
          unavailable: places("unavailable"),
        }}
      />
      <TextField
        label={t("fields.locationLabel")}
        name="locationLabel"
        autoComplete="off"
        value={location.label}
        error={message(errors["location.label"])}
        onChange={(event) => {
          set({ label: event.target.value });
        }}
      />
      <div className="grid gap-6 sm:grid-cols-2">
        <TextField
          label={t("fields.lat")}
          name="lat"
          inputMode="decimal"
          autoComplete="off"
          value={location.lat}
          error={message(errors["location.lat"])}
          onChange={(event) => {
            set({ lat: event.target.value });
          }}
        />
        <TextField
          label={t("fields.lon")}
          name="lon"
          inputMode="decimal"
          autoComplete="off"
          value={location.lon}
          error={message(errors["location.lon"])}
          onChange={(event) => {
            set({ lon: event.target.value });
          }}
        />
      </div>
    </div>
  );
}

/**
 * Step 3: the first admin: who they are on the calendar, and how they sign in and unlock displays.
 *
 * @param props - The step's state, errors, update, and today, and whether the name and email came from the owner's
 *   Lantern Home account.
 * @param props.state - The wizard's state.
 * @param props.errors - The fields' errors.
 * @param props.update - Changes the state.
 * @param props.today - Today in the household's zone, the latest birthday allowed.
 * @param props.fromAccount - Whether the setup link filled the name and email from Lantern Home, which the email's and
 *   password's help then say.
 * @returns The step.
 */
export function AdminStep({
  state,
  errors,
  update,
  today,
  fromAccount,
}: StepProps & { readonly fromAccount: boolean }) {
  const t = useTranslations("setup");
  const message = useMessage();
  const { admin } = state;
  const set = (patch: Partial<WizardState["admin"]>) => {
    update({ admin: { ...admin, ...patch } });
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="text-body text-text-muted">{t("admin.intro")}</p>
      <PersonFields
        value={admin}
        maxBirthday={today}
        errors={{
          name: errors["admin.name"],
          avatarEmoji: errors["admin.avatarEmoji"],
          birthday: errors["admin.birthday"],
        }}
        onChange={(person) => {
          set(person);
        }}
      />
      <TextField
        label={t("fields.email")}
        description={fromAccount ? t("fields.emailFromAccount") : undefined}
        name="email"
        type="email"
        autoComplete="email"
        required
        value={admin.email}
        error={message(errors["admin.email"])}
        onChange={(event) => {
          set({ email: event.target.value });
        }}
      />
      <div className="grid gap-6 sm:grid-cols-2">
        <TextField
          label={t("fields.password")}
          description={fromAccount ? t("fields.passwordFromAccount") : t("fields.passwordHelp")}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          value={admin.password}
          error={message(errors["admin.password"])}
          onChange={(event) => {
            set({ password: event.target.value });
          }}
        />
        <TextField
          label={t("fields.pin")}
          description={t("fields.pinHelp")}
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          required
          value={admin.pin}
          error={message(errors["admin.pin"])}
          onChange={(event) => {
            set({ pin: event.target.value });
          }}
        />
      </div>
    </div>
  );
}

/** Step 4: the rest of the family: none, or up to the setup request's limit. */
export function MembersStep({ state, errors, update, today }: StepProps) {
  const t = useTranslations("setup");
  const { members } = state;
  const room = canAddMember(members);
  const replace = (index: number, member: MemberDraft) => {
    update({ members: members.map((m, i) => (i === index ? member : m)) });
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="text-body text-text-muted">{t("members.intro")}</p>
      {members.map((member, index) => {
        const prefix = `members.${String(index)}`;
        const number = String(index + 1);
        return (
          <section
            key={member.key}
            aria-label={t("members.heading", { number })}
            className="flex flex-col gap-4 rounded-lg border p-4"
          >
            <PersonFields
              value={member}
              labelSuffix={t("members.labelSuffix", { number })}
              maxBirthday={today}
              errors={{
                name: errors[`${prefix}.name`],
                avatarEmoji: errors[`${prefix}.avatarEmoji`],
                birthday: errors[`${prefix}.birthday`],
              }}
              onChange={(person) => {
                replace(index, { ...member, ...person });
              }}
            />
            <div className="flex flex-wrap items-end justify-between gap-4">
              <Labelled label={`${t("fields.role")} (${t("members.labelSuffix", { number })})`}>
                <SegmentedControl
                  label={`${t("fields.role")} (${t("members.labelSuffix", { number })})`}
                  value={member.role}
                  options={[
                    { value: "adult", label: t("roles.adult") },
                    { value: "child", label: t("roles.child") },
                    { value: "contributor", label: t("roles.contributor") },
                  ]}
                  onValueChange={(role) => {
                    replace(index, { ...member, role });
                  }}
                />
              </Labelled>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  update({ members: members.filter((_, i) => i !== index) });
                }}
              >
                {t("members.remove", { number })}
              </Button>
            </div>
          </section>
        );
      })}
      {!room && (
        <p id="members-limit" className="text-body text-text-muted">
          {t("members.limit", { count: SETUP_MEMBERS_MAX })}
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        disabled={!room}
        aria-describedby={room ? undefined : "members-limit"}
        onClick={() => {
          const key = (members.at(-1)?.key ?? 0) + 1;
          update({
            members: [
              ...members,
              {
                key,
                name: "",
                color: nextColor(state),
                avatarEmoji: "",
                birthday: "",
                role: "child",
              },
            ],
          });
        }}
      >
        {t("members.add")}
      </Button>
    </div>
  );
}

/** The days a week can start on, by the number the household stores, as keys under `setup.weekdays`. */
const WEEKDAYS: Readonly<Partial<Record<number, "sunday" | "monday" | "saturday">>> = {
  0: "sunday",
  1: "monday",
  6: "saturday",
};

/** Step 5: everything on one screen before it is created. */
export function ReviewStep({
  state,
  reports = "hidden",
}: StepProps & { readonly reports?: ReportsOffer }) {
  const t = useTranslations("setup");
  const words = useTranslations("reports");
  const { household, location, admin, members } = state;
  const people = [{ ...admin, role: "admin" as const, key: -1 }, ...members];
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[auto_1fr]">
        <Row label={t("fields.householdName")}>{household.name}</Row>
        <Row label={t("fields.timezone")}>{household.timezone.replaceAll("_", " ")}</Row>
        <Row label={t("fields.locale")}>{household.locale}</Row>
        <Row label={t("fields.timeFormat")}>{t(`timeFormats.${household.timeFormat}`)}</Row>
        <Row label={t("fields.weekStart")}>
          {t(`weekdays.${WEEKDAYS[household.weekStart] ?? "sunday"}`)}
        </Row>
        <Row label={t("fields.units")}>{t(`units.${household.units}`)}</Row>
        <Row label={t("fields.locationLabel")}>
          {location.label.trim() === "" ? t("review.noLocation") : location.label}
        </Row>
        {reports !== "hidden" && (
          <Row label={t("fields.reports")}>
            {reports === "always" || state.reports ? words("on") : words("off")}
          </Row>
        )}
      </dl>
      <ul className="flex flex-col gap-3">
        {people.map((person) => (
          <li key={person.key} className="flex items-center gap-4">
            <MemberAvatar
              name={person.name}
              color={person.color}
              emoji={person.avatarEmoji === "" ? null : person.avatarEmoji}
              decorative
            />
            <span className="text-body font-semibold">{person.name}</span>
            <span className="text-body text-text-muted">{t(`roles.${person.role}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Send usage and error reports (TEL-1): what a report carries and never carries, and the switch, on to start with; on
 * the free plan the words that reports are always sent, with Upgrade.
 *
 * @param props - The step.
 * @param props.state - The form so far.
 * @param props.update - Takes the switch's new state.
 * @param props.mode - `ask` for the switch, `always` on the free plan.
 * @param props.upgradeUrl - Where a hosted household upgrades to Full, or null.
 */
export function ReportsStep({
  state,
  update,
  mode,
  upgradeUrl,
}: StepProps & { readonly mode: "ask" | "always"; readonly upgradeUrl: string | null }) {
  return (
    <ReportsChoice
      words={useReportsWords()}
      mode={mode}
      on={state.reports}
      onChange={(reports) => {
        update({ reports });
      }}
      upgradeUrl={upgradeUrl}
    />
  );
}

/** After setup: where to go next. Pairing starts on the display itself (#52); Settings arrive with #45. */
export function DoneStep({ result }: { result: SetupResponse }) {
  const t = useTranslations("setup");
  return (
    <div className="flex flex-col gap-6">
      <p className="text-body">{t("done.body", { name: result.household.name })}</p>
      <div className="flex flex-wrap gap-4">
        <Link href="/app" className={buttonVariants()}>
          {t("done.openApp")}
        </Link>
        <Link href="/display" className={buttonVariants({ variant: "secondary" })}>
          {t("done.pairDisplay")}
        </Link>
      </div>
      <p className="text-caption text-text-muted">{t("done.pairDisplayHelp")}</p>
    </div>
  );
}

/**
 * A visible label above a control that names itself (segmented controls carry `aria-label`), so the screen reads
 * like a form.
 *
 * @param props - The label text and the control.
 * @param props.label - The text.
 * @param props.children - The control.
 * @returns The labelled block.
 */
function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <span aria-hidden className="text-body font-semibold">
        {label}
      </span>
      {children}
    </div>
  );
}

/**
 * One row of the review list.
 *
 * @param props - Term and value.
 * @param props.label - The term.
 * @param props.children - The value.
 * @returns A `dt`/`dd` pair.
 */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-body text-text-muted">{label}</dt>
      <dd className="text-body font-semibold">{children}</dd>
    </>
  );
}

/**
 * The first palette colour nobody has yet, so new members differ at a glance.
 *
 * @param state - The form.
 * @returns A colour.
 */
function nextColor(state: WizardState): MemberDraft["color"] {
  const used = new Set([state.admin.color, ...state.members.map((m) => m.color)]);
  const order: MemberDraft["color"][] = [
    "coral",
    "sky",
    "mint",
    "sunflower",
    "lavender",
    "tangerine",
    "teal",
    "rose",
    "lime",
    "periwinkle",
    "orchid",
    "slate",
  ];
  return order.find((color) => !used.has(color)) ?? "slate";
}
