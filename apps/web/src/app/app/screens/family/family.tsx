// family.tsx: Settings → Family: the members in display order with a way into each one's editor, the deactivated ones
// below, and the button that adds a member. Admins only; the editor is a view under it.

"use client";

import { Temporal, type MeResponse } from "@app/shared";
import { PlusIcon } from "lucide-react";
import { useTimeZone, useTranslations } from "next-intl";
import { MemberAvatar } from "@/components/member-avatar";
import { NavList, NavRow } from "@/components/nav-row";
import { Button } from "@/components/ui/button";
import { useMembers } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { MemberEditor } from "./member-editor";

export interface FamilyScreenProps {
  readonly me: MeResponse;
  /** The segment after `family`: nothing for the list, `new`, or a member's id. */
  readonly selected: string | undefined;
}

/** The Family screen and the editor under it. */
export function FamilyScreen({ me, selected }: FamilyScreenProps) {
  const t = useTranslations("app.family");
  const roles = useTranslations("app.roles");
  const timeZone = useTimeZone() ?? "UTC";
  const members = useMembers("all");
  const today = Temporal.Now.plainDateISO(timeZone).toString();

  if (me.member?.role !== "admin") {
    return (
      <section className="flex flex-col gap-4">
        <ScreenTitle
          title={t("title")}
          backTo={appPath("more", "settings")}
          backLabel={t("back")}
        />
        <p className="text-body text-text-muted">{t("adminOnly")}</p>
      </section>
    );
  }

  if (selected !== undefined && members.data !== undefined) {
    const member = selected === "new" ? undefined : members.data.find((m) => m.id === selected);
    if (selected === "new" || member !== undefined) {
      return (
        <section className="flex flex-col gap-6">
          <ScreenTitle
            title={member === undefined ? t("editor.newTitle") : member.name}
            backTo={appPath("more", "settings", "family")}
            backLabel={t("back")}
          />
          <MemberEditor key={selected} member={member} members={members.data} today={today} />
        </section>
      );
    }
  }

  const active = members.data?.filter((member) => member.active) ?? [];
  const inactive = members.data?.filter((member) => !member.active) ?? [];
  return (
    <section className="flex flex-col gap-6">
      <ScreenTitle title={t("title")} backTo={appPath("more", "settings")} backLabel={t("back")} />
      <NavList aria-label={t("title")}>
        {active.map((member) => (
          <NavRow
            key={member.id}
            href={appPath("more", "settings", "family", member.id)}
            onNavigate={navigate}
            leading={
              <MemberAvatar
                name={member.name}
                color={member.color}
                emoji={member.avatarEmoji}
                buddy={member.buddyId ?? null}
                photoUrl={member.avatarUrl}
                decorative
              />
            }
            description={
              member.email === null ? roles(member.role) : `${roles(member.role)} · ${member.email}`
            }
          >
            {member.name}
          </NavRow>
        ))}
      </NavList>
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => {
          navigate(appPath("more", "settings", "family", "new"));
        }}
      >
        <PlusIcon data-icon="inline-start" />
        {t("add")}
      </Button>
      {inactive.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-text-muted">{t("deactivated")}</h2>
          <NavList aria-label={t("deactivated")}>
            {inactive.map((member) => (
              <NavRow
                key={member.id}
                href={appPath("more", "settings", "family", member.id)}
                onNavigate={navigate}
                leading={
                  <MemberAvatar
                    name={member.name}
                    color={member.color}
                    emoji={member.avatarEmoji}
                    buddy={member.buddyId ?? null}
                    photoUrl={member.avatarUrl}
                    size="sm"
                    decorative
                    className="opacity-60"
                  />
                }
                description={t("inactive")}
              >
                {member.name}
              </NavRow>
            ))}
          </NavList>
        </div>
      )}
    </section>
  );
}
