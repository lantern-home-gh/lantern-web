// chores.tsx: the Today panel's chores section: each member on screen's progress today, with a way to the Chores tab.
"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { MemberProgress } from "@/components/chores/member-progress";
import { Button } from "@/components/ui/button";
import { useChoreProgress } from "@/lib/chore-progress";
import { navigate } from "@/lib/navigation";
import { MEMBERS_PARAM } from "../app/header";
import { displayPath } from "./router";

/**
 * The section; nothing while no one has chores today.
 *
 * @param props - Whose progress it shows.
 * @param props.memberIds - The members the display shows, or null for everyone.
 */
export function TodaysChoresSection({
  memberIds,
}: {
  readonly memberIds: readonly string[] | null;
}) {
  const t = useTranslations("display.today");
  const params = useSearchParams();
  const rows = (useChoreProgress(memberIds) ?? []).filter((row) => row.total > 0);
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("chores")} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-body font-semibold text-text-muted">{t("chores")}</h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // A tab keeps the header's member filter, as the rail's tabs do.
            const members = params.get(MEMBERS_PARAM);
            const query =
              members === null
                ? ""
                : `?${new URLSearchParams({ [MEMBERS_PARAM]: members }).toString()}`;
            navigate(`${displayPath("chores")}${query}`);
          }}
        >
          {t("allChores")}
        </Button>
      </div>
      <div className="rounded-card border bg-card p-3">
        <MemberProgress rows={rows} />
      </div>
    </section>
  );
}
