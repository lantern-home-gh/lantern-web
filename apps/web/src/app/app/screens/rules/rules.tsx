// rules.tsx: Settings → Member rules: the keyword rules in the order they're tried, each with its words and members and
// a way into its editor, and the button that adds one. Admins only; the editor is a view under it.

"use client";

import type { MeResponse, Member, MemberRule } from "@app/shared";
import { PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { NavList, NavRow } from "@/components/nav-row";
import { Button } from "@/components/ui/button";
import { useMemberRules, useMembers } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { RuleEditor } from "./rule-editor";

export interface RulesScreenProps {
  readonly me: MeResponse;
  /** The segment after `rules`: nothing for the list, `new`, or a rule's id. */
  readonly selected: string | undefined;
}

/** The Member rules screen and the editor under it. */
export function RulesScreen({ me, selected }: RulesScreenProps) {
  const t = useTranslations("app.rules");
  const settings = useTranslations("app.settings");
  const rules = useMemberRules();
  const members = useMembers(true);
  const locale = useLocale();
  const back = { backTo: appPath("more", "settings"), backLabel: settings("back") };

  if (me.member?.role !== "admin") {
    return (
      <section className="flex flex-col gap-4">
        <ScreenTitle title={t("title")} {...back} />
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      </section>
    );
  }

  if (selected !== undefined && rules.data !== undefined && members.data !== undefined) {
    const rule = selected === "new" ? undefined : rules.data.find((r) => r.id === selected);
    if (selected === "new" || rule !== undefined) {
      return (
        <section className="flex flex-col gap-6">
          <ScreenTitle
            title={rule === undefined ? t("editor.newTitle") : t("editor.editTitle")}
            backTo={appPath("more", "settings", "rules")}
            backLabel={settings("back")}
          />
          <RuleEditor key={selected} rule={rule} rules={rules.data} members={members.data} />
        </section>
      );
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} {...back} />
      <p className="text-body text-text-muted">{t("intro")}</p>
      {rules.isSuccess && rules.data.length === 0 && (
        <p className="text-body text-text-muted">{t("none")}</p>
      )}
      {(rules.data?.length ?? 0) > 0 && (
        <NavList aria-label={t("title")}>
          {(rules.data ?? []).map((rule) => (
            <NavRow
              key={rule.id}
              href={appPath("more", "settings", "rules", rule.id)}
              onNavigate={navigate}
              leading={<MemberDot rule={rule} members={members.data ?? []} />}
              description={namesOf(rule, members.data ?? [], locale)}
            >
              {rule.matchType === "contains"
                ? t("contains", { pattern: rule.pattern })
                : t("matches", { pattern: rule.pattern })}
            </NavRow>
          ))}
        </NavList>
      )}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => {
          navigate(appPath("more", "settings", "rules", "new"));
        }}
      >
        <PlusIcon data-icon="inline-start" />
        {t("add")}
      </Button>
    </section>
  );
}

/**
 * The rule's members by name, in the household's order.
 *
 * @param rule - The rule.
 * @param members - The active members.
 * @param locale - The page's locale, whose list format joins them.
 * @returns The names, joined with the locale's list format.
 */
function namesOf(rule: MemberRule, members: readonly Member[], locale: string): string {
  const names = members.filter((m) => rule.memberIds.includes(m.id)).map((m) => m.name);
  return new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
}

/**
 * A dot in the colour the rule's events take: its first member's.
 *
 * @param props - The rule and the members.
 * @param props.rule - The rule.
 * @param props.members - The active members.
 */
function MemberDot({
  rule,
  members,
}: {
  readonly rule: MemberRule;
  readonly members: readonly Member[];
}) {
  const first = members.find((m) => rule.memberIds.includes(m.id));
  return (
    <span
      aria-hidden
      className="block size-3 rounded-full bg-muted"
      style={
        first === undefined ? undefined : { backgroundColor: `var(--member-${first.color}-accent)` }
      }
    />
  );
}
