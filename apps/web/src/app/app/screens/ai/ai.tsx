// ai.tsx: Settings → AI: the household's AI provider (None, an OpenAI-compatible server, or Anthropic), tested and
// saved, and what leaves the server with each. Admins only.
"use client";

import { ApiError, type AiProviderView, type MeResponse } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { SelectField } from "@/components/select-field";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAiProvider } from "@/lib/queries";
import { usePlanOffers } from "@/lib/plan";
import { PlanOff } from "../plan-off";
import { appPath } from "../../router";
import { ConfirmDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import { useRemoveAiProvider, useSaveAiProvider } from "./ai-writes";
import { DemoOff } from "../demo-off";

/** The model Settings suggests for Anthropic: its current default model. */
const ANTHROPIC_MODEL = "claude-opus-5-5";

/** The failures a save can show in words, by the problem's code; anything else is `failed`. */
const KNOWN_FAILURES = [
  "ai_unreachable",
  "ai_unauthorized",
  "ai_unknown_model",
  "ai_rate_limited",
  "ai_refused",
  "ai_bad_response",
  "api_key_required",
  "validation",
] as const;

type Failure = (typeof KNOWN_FAILURES)[number] | "failed";

/** The provider as edited. */
interface Draft {
  readonly kind: "openai" | "anthropic";
  readonly endpoint: string;
  readonly model: string;
  readonly vision: boolean;
}

/**
 * The form for a provider, or Anthropic's defaults for None.
 *
 * @param provider - The stored provider, or null.
 * @returns The draft.
 */
function draftOf(provider: AiProviderView | null): Draft {
  if (provider === null) {
    return { kind: "anthropic", endpoint: "", model: ANTHROPIC_MODEL, vision: true };
  }
  return {
    kind: provider.kind,
    endpoint: provider.endpoint ?? "",
    model: provider.model,
    vision: provider.vision,
  };
}

/**
 * The AI screen (AI-1).
 *
 * @param props - The signed-in person.
 * @param props.me - The signed-in person; only an admin sees the provider.
 */
export function AiScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.ai");
  const settings = useTranslations("app.settings");
  const isAdmin = me.member?.role === "admin";
  const offered = usePlanOffers("ai");
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title={t("title")}
        backTo={appPath("more", "settings")}
        backLabel={settings("back")}
      />
      <DemoOff />
      {!offered ? (
        <PlanOff feature="ai" />
      ) : isAdmin ? (
        <ProviderSection />
      ) : (
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      )}
    </section>
  );
}

// The provider: None or the one saved, the form, and Turn off. The key is a field never filled from the server, which
// never sends it back; left blank, a save keeps the stored one for the same provider and server.
function ProviderSection() {
  const t = useTranslations("app.ai");
  const provider = useAiProvider(true);
  const current = provider.data ?? null;
  const save = useSaveAiProvider();
  const remove = useRemoveAiProvider();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [confirming, setConfirming] = useState(false);
  const visionId = useId();
  const shown = draft ?? draftOf(current);
  const edit = (patch: Partial<Draft>) => {
    setDraft({ ...shown, ...patch });
  };

  async function submit() {
    setFailure(null);
    const key = apiKey.trim() === "" ? {} : { apiKey: apiKey.trim() };
    try {
      await save.mutateAsync(
        shown.kind === "anthropic"
          ? { kind: "anthropic", model: shown.model.trim(), vision: shown.vision, ...key }
          : {
              kind: "openai",
              endpoint: shown.endpoint.trim(),
              model: shown.model.trim(),
              vision: shown.vision,
              ...key,
            },
      );
      setDraft(null);
      setApiKey("");
    } catch (error) {
      const code = error instanceof ApiError ? error.problem.code : undefined;
      setFailure(KNOWN_FAILURES.find((known) => known === code) ?? "failed");
    }
  }

  return (
    <>
      <SettingsSection title={t("provider")} description={t("providerDescription")}>
        <p role="status" className="text-body font-semibold">
          {current === null
            ? t("none")
            : t("using", { provider: t(`kinds.${current.kind}`), model: current.model })}
        </p>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <SelectField
            label={t("kind")}
            value={shown.kind}
            options={(["anthropic", "openai"] as const).map((kind) => ({
              value: kind,
              label: t(`kinds.${kind}`),
            }))}
            onValueChange={(kind) => {
              edit(
                kind === "anthropic"
                  ? { kind, model: ANTHROPIC_MODEL, vision: true }
                  : { kind, model: "", vision: false },
              );
            }}
          />
          {shown.kind === "openai" && (
            <TextField
              label={t("endpoint")}
              description={t("endpointHint")}
              value={shown.endpoint}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                edit({ endpoint: event.target.value });
              }}
            />
          )}
          <TextField
            label={t("model")}
            description={
              shown.kind === "anthropic" ? t("modelHintAnthropic") : t("modelHintOpenai")
            }
            value={shown.model}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              edit({ model: event.target.value });
            }}
          />
          <TextField
            label={t("apiKey")}
            description={
              current?.hasKey === true && current.kind === shown.kind
                ? t("apiKeyKeep")
                : shown.kind === "anthropic"
                  ? t("apiKeyHintAnthropic")
                  : t("apiKeyHintOpenai")
            }
            type="password"
            value={apiKey}
            autoComplete="new-password"
            onChange={(event) => {
              setApiKey(event.target.value);
            }}
          />
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span id={visionId} className="text-body font-semibold">
                {t("vision")}
              </span>
              <span className="text-caption text-text-muted">{t("visionHint")}</span>
            </div>
            <Switch
              aria-labelledby={visionId}
              checked={shown.vision}
              onCheckedChange={(vision) => {
                edit({ vision });
              }}
            />
          </div>
          {failure !== null && (
            <p role="alert" className="text-body text-member-coral-ink">
              {t(`failures.${failure}`)}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              pending={save.isPending}
              disabled={
                shown.model.trim() === "" ||
                (shown.kind === "openai" && shown.endpoint.trim() === "")
              }
            >
              {save.isPending ? t("saving") : t("save")}
            </Button>
            {current !== null && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setConfirming(true);
                }}
              >
                {t("turnOff")}
              </Button>
            )}
          </div>
        </form>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t("confirmTitle")}
          description={t("confirmDescription")}
          confirmLabel={t("turnOff")}
          onConfirm={async () => {
            await remove.mutateAsync({});
            setDraft(null);
            setApiKey("");
          }}
        />
      </SettingsSection>
      <SettingsSection title={t("leaves")} description={t(`leavesDescription.${shown.kind}`)}>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body">
          <li>{t("sent.imports")}</li>
          <li>{t("sent.ideas")}</li>
          <li>{t("sent.captions")}</li>
          <li>{t("sent.duplicates")}</li>
          <li>{t("sent.context")}</li>
        </ul>
        <p className="text-caption text-text-muted">{t("neverSent")}</p>
      </SettingsSection>
    </>
  );
}
