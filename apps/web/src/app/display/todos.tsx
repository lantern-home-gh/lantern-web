// todos.tsx: the to-dos due today and the overdue ones, as a section of a display's Today panel, for the members on
// screen. It reads the board the shell keeps warm, so it works offline and changes with each list_item notice.
"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { TodaysTodosList, type TodaysTodoRow } from "@/components/todos/todays-todos-list";
import { Button } from "@/components/ui/button";
import { navigate } from "@/lib/navigation";
import { useListBoardView } from "@/lib/offline-lists";
import { useHousehold } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { MEMBERS_PARAM, readVisible } from "../app/header";
import { sectionChip } from "../app/screens/todos/sections";
import { shownMembers } from "./meals-choice";
import { displayPath } from "./router";
import { todaysTodos } from "./todos-choice";

/**
 * The section: the overdue to-dos, then today's, each with its list and due chip, and a way to the To-dos tab;
 * nothing on a day with none.
 *
 * @param props - Whose to-dos.
 * @param props.memberIds - The members the display shows (DSP-2); null for everyone. The header's chips narrow them.
 * @returns The section, or nothing.
 */
export function TodaysTodosSection({
  memberIds,
}: {
  readonly memberIds: readonly string[] | null;
}) {
  const t = useTranslations("display.todos");
  const due = useTranslations("app.lists.due");
  const locale = useLocale();
  const household = useHousehold();
  const { lists } = useListBoardView();
  // The household's wall clock, moving on each minute, as the To-dos page's headings do.
  const now = useNow(household.data?.timezone ?? "UTC").toPlainDateTime();
  const hourCycle = household.data?.timeFormat === "h24" ? "h24" : "h12";
  const params = useSearchParams();
  const shown = shownMembers(memberIds, readVisible(params.get(MEMBERS_PARAM)));
  const words = {
    yesterday: due("yesterday"),
    today: due("today"),
    tomorrow: due("tomorrow"),
    overdue: (when: string) => due("overdue", { when }),
  };
  const rows: TodaysTodoRow[] = todaysTodos(lists ?? [], now, shown).flatMap((section) =>
    section.items.map((todo) => ({
      id: todo.id,
      text: todo.text,
      list: todo.list.name,
      color: todo.list.color,
      chip: sectionChip(todo, section.kind, now.toPlainDate(), locale, hourCycle, words),
    })),
  );
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("title")} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-body font-semibold text-text-muted">{t("title")}</h3>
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
            navigate(`${displayPath("todos")}${query}`);
          }}
        >
          {t("all")}
        </Button>
      </div>
      <div className="rounded-card border bg-card p-3">
        <TodaysTodosList rows={rows} />
      </div>
    </section>
  );
}
