// wizard.tsx: the setup wizard: five steps, validated one at a time, then one request to POST /api/v1/setup, which
// signs the admin in. The server has already decided the page should show (page.tsx).

// The token and the admin's password are checked by the server on their own steps, through POST /api/v1/setup/check.
"use client";

import {
  ApiError,
  apiFetch,
  setupResponseSchema,
  type ReportsStep as ReportsOffer,
  type SetupResponse,
  type SetupStatus,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useMemo, useState, useSyncExternalStore } from "react";
import * as z from "zod";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { detectHouseholdDefaults, todayIn } from "./defaults";
import {
  AdminStep,
  DoneStep,
  HouseholdStep,
  LocationStep,
  MembersStep,
  ReportsStep,
  ReviewStep,
} from "./steps";
import {
  asksForToken,
  stepsFor,
  toSetupRequest,
  handoverFromHash,
  validateStep,
  type FieldErrors,
  type Step,
  type WizardState,
} from "./state";

export interface SetupWizardProps {
  /** Where the token comes from, for the token field's help text. */
  readonly tokenSource: SetupStatus["tokenSource"];
  /** Whether Lantern Home hosts this household (APP_PLAN set): its token only ever comes in the setup link. */
  readonly hosted: boolean;
  /** The Lantern Home account page (APP_UPGRADE_URL), where a hosted household's setup link is; null if unset. */
  readonly accountUrl: string | null;
  /** How the server offers Send usage and error reports (TEL-1): hidden with nowhere to send, or always on Free. */
  readonly reports: ReportsOffer;
}

/** Why the request failed, beyond a field error; keys under `setup.failures`. */
type Failure = "complete" | "invalid" | "unavailable";

/**
 * The wizard, once the page has hydrated. NOTE: the form starts from the browser's own zone and language, which the
 * server can't know. Rendered on the server too, its first render would differ from the server's, and React would
 * then render the whole document again on the client, which drops the theme the inline script set before paint
 * (setup always showed the light theme, #338). So the server and the hydrating client render nothing here, and the
 * wizard mounts right after.
 *
 * @param props - See {@link SetupWizardProps}.
 * @param props.tokenSource - Where the token comes from.
 * @returns The wizard, or nothing until hydrated.
 */
export function SetupWizard(props: SetupWizardProps) {
  const hydrated = useSyncExternalStore(subscribeNever, isBrowser, isServer);
  return hydrated ? <Wizard {...props} /> : null;
}

/** No subscription: once hydrated, a page stays so. */
const subscribeNever = () => () => undefined;
const isBrowser = () => true;
const isServer = () => false;

/**
 * The wizard itself. State lives here; each step renders a slice of it. Browser defaults are detected once, when it
 * mounts, on the client.
 *
 * @param props - See {@link SetupWizardProps}.
 * @param props.tokenSource - Where the token comes from.
 * @param props.hosted - Whether Lantern Home hosts this household.
 * @param props.accountUrl - The Lantern Home account page, for a hosted household opened without its setup link.
 * @param props.reports - How the server offers the reports setting, which decides whether its step shows.
 * @returns The current step with its navigation, or for a hosted household without its link, the way back to it.
 */
function Wizard({ tokenSource, hosted, accountUrl, reports }: SetupWizardProps) {
  const t = useTranslations("setup");
  const [state, setState] = useState<WizardState>(() => initialState());
  // Read once: the token arrived in the link (and was taken out of the address) or it didn't.
  const [handedOver] = useState(() => state.token !== "");
  const [step, setStep] = useState<Step>("household");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SetupResponse | null>(null);
  const today = useMemo(() => todayIn(state.household.timezone), [state.household.timezone]);

  const steps = stepsFor(reports);
  const index = step === "done" ? steps.length : steps.indexOf(step);
  const update = (patch: Partial<WizardState>) => {
    setState((current) => ({ ...current, ...patch }));
  };

  async function next() {
    const found = validateStep(step, state, today);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setFailure(null);
    if (step === "household" || step === "admin") {
      // Only the server knows the token and the common passwords. Asked here, a wrong one is reported on the step
      // where it was typed; found only by Create household, it sent people back from the end, and a wrong token made
      // the location step's place search fail as if it were broken (#1278).
      setPending(true);
      try {
        await apiFetch(z.undefined(), "/setup/check", {
          method: "POST",
          body: {
            token: state.token.trim(),
            ...(step === "admin" ? { password: state.admin.password } : {}),
          },
        });
      } catch (error) {
        refused(error);
        return;
      } finally {
        setPending(false);
      }
    }
    const following = steps[index + 1];
    if (following !== undefined) setStep(following);
  }

  function back() {
    setErrors({});
    const previous = steps[index - 1];
    if (previous !== undefined) setStep(previous);
  }

  async function submit() {
    setPending(true);
    setFailure(null);
    try {
      const created = await apiFetch(setupResponseSchema, "/setup", {
        method: "POST",
        body: toSetupRequest(state, reports),
      });
      setResult(created);
      setStep("done");
    } catch (error) {
      refused(error);
    } finally {
      setPending(false);
    }
  }

  /**
   * Shows what the server refused, from a step's check or from Create household: a field error on the step where the
   * field is (the token or password may have changed since their checks), or a failure under the form.
   *
   * @param error - What the request threw.
   */
  function refused(error: unknown) {
    if (error instanceof ApiError && error.problem.code === "setup_token_invalid") {
      setErrors({ token: "token" });
      setStep("household");
    } else if (error instanceof ApiError && error.problem.code === "setup_complete") {
      setFailure("complete");
    } else if (error instanceof ApiError && error.problem.code === "common_password") {
      setErrors({ "admin.password": "commonPassword" });
      setStep("admin");
    } else if (error instanceof ApiError && error.status === 409) {
      setErrors({ "admin.email": "emailTaken" });
      setStep("admin");
    } else if (error instanceof ApiError && error.status === 400) {
      setFailure("invalid");
    } else {
      setFailure("unavailable");
    }
  }

  const stepProps = { state, errors, update, today };
  const askToken = asksForToken(handedOver, errors.token !== undefined);
  // A hosted household's token only ever comes in its setup link: opened without it, nothing here could be typed in,
  // so the wizard points back to the account page that has the link.
  if (hosted && !handedOver) {
    return (
      <div className="relative mx-auto flex w-full max-w-md flex-col items-start gap-4 rounded-3xl border border-border bg-surface p-8 shadow-lg">
        <h2 className="text-title">{t("hosted.title")}</h2>
        <p className="text-body text-text-muted">{t("hosted.lead")}</p>
        {accountUrl !== null && (
          <a href={accountUrl} className={buttonVariants()}>
            {t("hosted.open")}
          </a>
        )}
      </div>
    );
  }
  return (
    <div className="relative mx-auto flex w-full max-w-2xl flex-col gap-6">
      {/* A bar per step, filled up to the current one; the names show from sm up, and the step's own heading below
          says where you are on a phone. */}
      <ol className="grid grid-cols-5 gap-1.5" aria-label={t("progress")}>
        {steps.map((name, i) => (
          <li
            key={name}
            aria-current={name === step ? "step" : undefined}
            className="group flex flex-col gap-1.5"
          >
            <span
              aria-hidden
              className={cn("h-1.5 rounded-full", i <= index ? "bg-primary" : "bg-input")}
            />
            <span className="sr-only text-caption font-semibold text-text-muted group-aria-[current=step]:font-extrabold group-aria-[current=step]:text-primary sm:not-sr-only">
              {t(`steps.${name}.title`)}
            </span>
          </li>
        ))}
      </ol>
      <form
        noValidate
        className="flex flex-col gap-6 rounded-3xl border border-border bg-surface p-5 shadow-lg sm:p-8"
        onSubmit={(event) => {
          event.preventDefault();
          if (step === "review") void submit();
          else if (step !== "done") void next();
        }}
      >
        <header className="flex flex-col gap-2">
          <h2 className="text-title">{t(`steps.${step}.title`)}</h2>
          {step !== "done" && (
            <p className="text-body text-text-muted">{t(`steps.${step}.lead`)}</p>
          )}
        </header>
        {step === "household" && <HouseholdStep {...stepProps} askToken={askToken} />}
        {step === "location" && <LocationStep {...stepProps} />}
        {step === "admin" && <AdminStep {...stepProps} fromAccount={hosted && handedOver} />}
        {step === "members" && <MembersStep {...stepProps} />}
        {step === "reports" && reports !== "hidden" && (
          <ReportsStep {...stepProps} mode={reports} upgradeUrl={accountUrl} />
        )}
        {step === "review" && <ReviewStep {...stepProps} reports={reports} />}
        {step === "done" && result !== null && <DoneStep result={result} />}
        {failure !== null && (
          <p role="alert" className="text-destructive text-body">
            {t(`failures.${failure}`)}
          </p>
        )}
        {step !== "done" && (
          <div className="flex flex-wrap justify-between gap-4">
            <Button type="button" variant="ghost" onClick={back} disabled={index === 0 || pending}>
              {t("back")}
            </Button>
            <Button type="submit" disabled={pending}>
              {step === "review"
                ? pending
                  ? t("creating")
                  : t("create")
                : pending
                  ? t("checking")
                  : step === "location" && isLocationEmpty(state)
                    ? t("skip")
                    : t("next")}
            </Button>
          </div>
        )}
      </form>
      {/* Where the token comes from means something only to whoever runs the server. */}
      {step === "household" && askToken && !hosted && (
        <p className="text-caption text-text-muted">
          {tokenSource === "env" ? t("tokenSource.env") : t("tokenSource.log")}
        </p>
      )}
    </div>
  );
}

/**
 * The empty form, with the browser's defaults filled in, and what the address's fragment hands over: the setup token,
 * and for a hosted household the owner's name and email.
 *
 * @returns The state the wizard starts from.
 * Side effect: takes the token out of the address.
 */
function initialState(): WizardState {
  const defaults = detectHouseholdDefaults({
    language: typeof navigator === "undefined" ? undefined : navigator.language,
  });
  // What the setup link hands over (the token, and a hosted owner's name and email) fills the form, and leaves the
  // address at once, so it isn't kept in history.
  const { token, name, email } = handoverFromHash(window.location.hash);
  if (window.location.hash !== "") {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return {
    token,
    household: { name: "", ...defaults },
    location: { label: "", lat: "", lon: "" },
    admin: {
      name,
      color: "coral",
      avatarEmoji: "",
      birthday: "",
      email,
      password: "",
      pin: "",
    },
    members: [],
    reports: true,
  };
}

/**
 * Whether the location step was left blank, so its button reads "Skip".
 *
 * @param state - The form.
 * @returns True when nothing was typed.
 */
function isLocationEmpty(state: WizardState): boolean {
  const { label, lat, lon } = state.location;
  return label.trim() === "" && lat.trim() === "" && lon.trim() === "";
}
