// holidays-form.tsx: Settings → Calendars → Add holidays: a country, optionally one of its regions, whether observances
// show, and the calendar's name and colour. The holidays are worked out on the server; nothing is fetched.
"use client";

import type { Calendar, HolidayPlace, Member, MemberColor } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { ColorPicker } from "@/components/color-picker";
import { MemberPicker } from "@/components/member-picker";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useHolidayCountries, useHolidayRegions } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { failureOf } from "../family/dialogs";
import { nextColor } from "../family/form";
import { useCreateHolidayCalendar } from "./mutations";

export interface HolidaysFormProps {
  /** The calendars there are, for a colour that isn't taken yet. */
  readonly calendars: readonly Calendar[];
  readonly members: readonly Member[];
}

/** The select's value for "the whole country". */
const WHOLE_COUNTRY = "";

/** The form. */
export function HolidaysForm({ calendars, members }: HolidaysFormProps) {
  const t = useTranslations("app.calendars.holidays");
  const editor = useTranslations("app.calendars.editor");
  const colors = useTranslations("setup.colors");
  const countries = useHolidayCountries();
  const [country, setCountry] = useState<string | null>(null);
  const regions = useHolidayRegions(country);
  const [region, setRegion] = useState(WHOLE_COUNTRY);
  const [observances, setObservances] = useState(false);
  // The name follows the place until someone types their own.
  const [name, setName] = useState<string | null>(null);
  const [color, setColor] = useState<MemberColor>(() => nextColor(calendars));
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<"invalid" | "unavailable" | null>(null);
  const create = useCreateHolidayCalendar();
  const observancesId = useId();

  const nameOf = (places: readonly HolidayPlace[] | undefined, code: string) =>
    places?.find((place) => place.code === code)?.name;
  const place =
    country === null
      ? ""
      : region === WHOLE_COUNTRY
        ? (nameOf(countries.data, country) ?? country)
        : (nameOf(regions.data, region) ?? region);
  const shownName = name ?? (place === "" ? "" : t("defaultName", { place }));

  async function submit() {
    setMissing(country === null);
    if (country === null || shownName.trim() === "") return;
    setFailure(null);
    try {
      await create.mutateAsync({
        name: shownName.trim(),
        color,
        country,
        region: region === WHOLE_COUNTRY ? null : region,
        observances,
        defaultMemberIds: memberIds,
      });
      navigate(appPath("more", "settings", "calendars"));
    } catch (error) {
      setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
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
      <SelectField
        label={t("country")}
        value={country ?? ""}
        onValueChange={(value) => {
          setCountry(value === "" ? null : value);
          setRegion(WHOLE_COUNTRY);
        }}
        options={[
          { value: "", label: t("choose") },
          ...(countries.data ?? []).map((option) => ({ value: option.code, label: option.name })),
        ]}
        error={missing ? t("countryRequired") : undefined}
      />
      {country !== null && (regions.data?.length ?? 0) > 0 && (
        <SelectField
          label={t("region")}
          value={region}
          onValueChange={setRegion}
          options={[
            {
              value: WHOLE_COUNTRY,
              label: t("wholeCountry", { country: nameOf(countries.data, country) ?? country }),
            },
            ...(regions.data ?? []).map((option) => ({ value: option.code, label: option.name })),
          ]}
          description={t("regionHint")}
        />
      )}
      <div className="flex min-h-8 items-center justify-between gap-4">
        <div className="flex flex-col">
          <span id={observancesId} className="text-body font-semibold">
            {t("observances")}
          </span>
          <span className="text-caption text-text-muted">{t("observancesHint")}</span>
        </div>
        <Switch
          aria-labelledby={observancesId}
          checked={observances}
          onCheckedChange={setObservances}
        />
      </div>
      <TextField
        label={editor("name")}
        value={shownName}
        autoComplete="off"
        onChange={(event) => {
          setName(event.target.value);
        }}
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
        <p className="text-caption text-text-muted">{t("membersHint")}</p>
      </div>
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t(`failures.${failure}`)}
        </p>
      )}
      <Button type="submit" disabled={create.isPending} className="self-start">
        {create.isPending ? t("adding") : t("submit")}
      </Button>
      <p className="text-caption text-text-muted">{t("credit")}</p>
    </form>
  );
}
