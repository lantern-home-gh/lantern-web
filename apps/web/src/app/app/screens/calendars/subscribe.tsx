// subscribe.tsx: Settings → Calendars → Subscribe: paste a calendar's link (Apple, Google, Proton, or any other, with
// that provider's steps beside the field), name it, pick its colour and usual members.

// The server fetches the link before saving, so a link that doesn't work is explained here, with its provider's fix.
"use client";

import {
  FEED_PROVIDERS,
  type Calendar,
  type FeedErrorCode,
  type FeedProvider,
  type Member,
  type MemberColor,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ColorPicker } from "@/components/color-picker";
import { MemberPicker } from "@/components/member-picker";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { appPath, navigate } from "../../router";
import { failureOf } from "../family/dialogs";
import { nextColor } from "../family/form";
import { guideProvider } from "./guide-provider";
import { useSubscribeCalendar } from "./mutations";
import { ProviderGuide } from "./provider-guide";
import { feedErrorOf, useFeedErrorText } from "./sync-status";

export interface SubscribeFormProps {
  /** The calendars there are, for a colour that isn't taken yet. */
  readonly calendars: readonly Calendar[];
  readonly members: readonly Member[];
}

/** The form. */
export function SubscribeForm({ calendars, members }: SubscribeFormProps) {
  const t = useTranslations("app.calendars.subscribe");
  const editor = useTranslations("app.calendars.editor");
  const providers = useTranslations("app.calendars.providers");
  const errorText = useFeedErrorText();
  const colors = useTranslations("setup.colors");
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState<MemberColor>(() => nextColor(calendars));
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [missing, setMissing] = useState<{ link: boolean; name: boolean }>({
    link: false,
    name: false,
  });
  const [failure, setFailure] = useState<FeedErrorCode | "invalid" | "unavailable" | null>(null);
  const subscribe = useSubscribeCalendar();
  // The provider whose steps show: the pasted link's, Another calendar for one Lantern doesn't recognise, or with the
  // field empty the one picked (Apple at first).
  const [picked, setPicked] = useState<FeedProvider>("icloud");
  const { provider, fromLink } = guideProvider(link, picked);

  async function submit() {
    const found = { link: link.trim() === "", name: name.trim() === "" };
    setMissing(found);
    if (found.link || found.name) return;
    setFailure(null);
    try {
      await subscribe.mutateAsync({
        name: name.trim(),
        color,
        link: link.trim(),
        defaultMemberIds: memberIds,
      });
      navigate(appPath("more", "settings", "calendars"));
    } catch (error) {
      setFailure(
        feedErrorOf(error) ?? (failureOf(error) === "unavailable" ? "unavailable" : "invalid"),
      );
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-body text-text-muted">{t("intro")}</p>
      <div className="flex flex-col gap-2">
        <p id="subscribe-where" className="text-body font-medium">
          {t("where")}
        </p>
        <ToggleGroup
          variant="outline"
          aria-labelledby="subscribe-where"
          className="flex-wrap"
          value={[provider]}
          onValueChange={(values: unknown[]) => {
            // Base UI reports the pressed items; a tap on the pressed one sends an empty list, which changes nothing.
            const next = FEED_PROVIDERS.find((value) => value === values[0]);
            if (next !== undefined) setPicked(next);
          }}
        >
          {FEED_PROVIDERS.map((value) => (
            <ToggleGroupItem key={value} value={value} disabled={fromLink}>
              {providers(value)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <details className="rounded-xl border bg-card p-3">
        <summary
          data-slot="touch"
          className="min-h-8 cursor-pointer content-center text-body font-medium"
        >
          {t(`guides.${provider}.title`)}
        </summary>
        <div className="pt-2">
          <ProviderGuide provider={provider} />
        </div>
      </details>
      <TextField
        label={t("link")}
        description={t("linkHint")}
        value={link}
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => {
          setLink(event.target.value);
        }}
        error={missing.link ? t("linkRequired") : undefined}
      />
      <TextField
        label={editor("name")}
        value={name}
        autoComplete="off"
        onChange={(event) => {
          setName(event.target.value);
        }}
        error={missing.name ? editor("nameRequired") : undefined}
      />
      <ColorPicker
        label={editor("color")}
        value={color}
        colorName={(value) => colors(value)}
        onValueChange={setColor}
      />
      <div className="flex flex-col gap-2">
        <MemberPicker
          label={editor("members")}
          members={members}
          selected={memberIds}
          onChange={setMemberIds}
        />
        <p className="text-caption text-text-muted">{editor("membersHint")}</p>
      </div>
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {failure === "invalid" || failure === "unavailable"
            ? t(`failures.${failure}`)
            : errorText(provider, failure)}
        </p>
      )}
      <Button type="submit" disabled={subscribe.isPending} className="self-start">
        {subscribe.isPending ? t("checking") : t("submit")}
      </Button>
    </form>
  );
}
