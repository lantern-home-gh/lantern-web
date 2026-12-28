// todo-add.tsx: To-dos' quick add: a to-do's text as typed, the list it goes on while several lists' to-dos show, who
// it's for, and an optional due day; on a phone, only the text until something is typed.
"use client";

import type { Member, Temporal } from "@app/shared";
import { ChevronDownIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { QuickAddRow } from "@/components/lists/quick-add-row";
import { MemberAvatar } from "@/components/member-avatar";
import { SelectField } from "@/components/select-field";
import { AvatarGroup } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAddRequest } from "@/lib/add-request";
import type { ListView } from "@/lib/offline-lists";
import { cn } from "@/lib/utils";
import { DueButton } from "./due-button";

/** The longest to-do the API takes. */
const MAX_TEXT = 200;

/** A to-do as quick add makes it. */
export interface NewTodo {
  readonly text: string;
  readonly dueDate: Temporal.PlainDate | null;
  /** Everyone it's for (LST-8); empty for no one. */
  readonly assigneeIds: readonly string[];
}

export interface TodoAddProps {
  /** The household's to-do lists, in board order. */
  readonly lists: readonly ListView[];
  /** The list the page is narrowed to, which every to-do added goes on. */
  readonly open: ListView | undefined;
  /** Who a to-do can be for, in the household's order. */
  readonly members: readonly Member[];
  /** The person chip chosen, whom a to-do is for until other people are picked, so it stays in view; null for none. */
  readonly whose: string | null;
  /** Today in the household's zone, for the due day's words. */
  readonly today: Temporal.PlainDate;
  /** The household's first day of the week: 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  /** Inside a card (Home's): no surface or padding of its own, and a quiet + until something is typed. */
  readonly inCard?: boolean;
  /** Called with the list and the to-do; the screen queues it. */
  readonly onAdd: (listId: string, todo: NewTodo) => void;
}

/**
 * The row: the text field and its Add button, then the list picker (only while several lists' to-dos show), who it's
 * for (a menu of the members, any number ticked), and the due day. Under 36rem of its own width (a phone, a card on
 * Home) the row is the text field alone until something is typed or chosen, and the choices then take a line under it
 * (#2052); wider, they always stand beside it. The text stays as typed, not read as an amount as Lists' quick add reads
 * it, since a to-do's row shows no amount: "3 loads of washing" is a to-do, not 3 of one. The day and the people go back
 * after each add, to none and to the chosen person chip's member, and the people also when another chip is chosen; the
 * list chosen stays.
 *
 * @returns Nothing before a to-do list exists.
 */
export function TodoAdd({
  lists,
  open,
  members,
  whose,
  today,
  weekStart,
  inCard = false,
  onAdd,
}: TodoAddProps) {
  const t = useTranslations("app.todos.add");
  const locale = useLocale();
  const inputId = useId();
  // Home's quick add asks for a to-do: the field takes the focus.
  useAddRequest(() => {
    document.getElementById(inputId)?.focus();
  });
  const [chosen, setChosen] = useState<string | null>(null);
  const [line, setLine] = useState("");
  // Undefined until a day, or No date, is chosen, so going back to No date doesn't put the choices away mid-press.
  const [day, setDay] = useState<Temporal.PlainDate | null | undefined>(undefined);
  // The people picked and the person chip they were picked under: once another chip is chosen, or after an add, the
  // menu is back on its chip's member, so a to-do added under someone's chip is theirs and stays in view.
  const [picked, setPicked] = useState<{
    readonly under: string | null;
    readonly ids: readonly string[];
  } | null>(null);
  const chip = whose === null ? [] : [whose];
  const people = picked?.under === whose ? picked.ids : chip;
  const forMembers = members.filter((member) => people.includes(member.id));
  // The open list, else the one picked, else the first; a picked list deleted meanwhile falls back to the first.
  const target = open ?? lists.find((list) => list.id === chosen) ?? lists[0];
  if (target === undefined) return null;
  // Whether a to-do is being written. Read from what was typed and chosen, not from the focus: iOS drops the field's
  // focus before a tap on a choice lands, which would take the choice away from under the finger.
  const writing = line.trim() !== "" || day !== undefined || picked !== null;
  return (
    <div className={cn("@container", !inCard && "rounded-card bg-surface p-2.5")}>
      <div className="flex flex-wrap items-center gap-2">
        <QuickAddRow
          className="min-w-56 flex-1"
          quiet={inCard}
          value={line}
          onValueChange={setLine}
          inputId={inputId}
          label={t("to", { name: target.name })}
          placeholder={t("placeholder")}
          addLabel={t("add")}
          voice={{ label: t("voice"), listeningLabel: t("listening") }}
          onAdd={(typed) => {
            onAdd(target.id, {
              text: typed.slice(0, MAX_TEXT),
              dueDate: day ?? null,
              assigneeIds: forMembers.map((member) => member.id),
            });
            setDay(undefined);
            setPicked(null);
          }}
        />
        <div
          className={cn(
            "w-full flex-wrap items-center gap-2 transition-opacity duration-150 @min-[36rem]:flex @min-[36rem]:w-auto starting:opacity-0",
            writing ? "flex" : "hidden",
          )}
        >
          {open === undefined && lists.length > 1 && (
            <div className="min-w-32 flex-1 @min-[36rem]:w-44 @min-[36rem]:flex-none">
              <SelectField
                label={t("list")}
                hideLabel
                value={target.id}
                onValueChange={setChosen}
                options={lists.map((list) => ({ value: list.id, label: list.name }))}
              />
            </div>
          )}
          {members.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    aria-label={t("forPeople", {
                      count: forMembers.length,
                      names: new Intl.ListFormat(locale, { type: "conjunction" }).format(
                        forMembers.map((member) => member.name),
                      ),
                    })}
                    className="text-caption font-semibold text-text-muted"
                  />
                }
              >
                {t("for")}
                {forMembers.length === 0 ? (
                  <span className="text-text">{t("nobody")}</span>
                ) : (
                  <AvatarGroup>
                    {forMembers.map((member) => (
                      <MemberAvatar
                        key={member.id}
                        size="sm"
                        name={member.name}
                        color={member.color}
                        emoji={member.avatarEmoji}
                        buddy={member.buddyId ?? null}
                        photoUrl={member.avatarUrl}
                      />
                    ))}
                  </AvatarGroup>
                )}
                <ChevronDownIcon data-icon="inline-end" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t("for")}</DropdownMenuLabel>
                  {members.map((member) => (
                    <DropdownMenuCheckboxItem
                      key={member.id}
                      checked={people.includes(member.id)}
                      onCheckedChange={(checked) => {
                        setPicked({
                          under: whose,
                          ids: checked
                            ? [...people, member.id]
                            : people.filter((id) => id !== member.id),
                        });
                      }}
                    >
                      {/* The item is named by the name beside it. */}
                      <span aria-hidden className="flex">
                        <MemberAvatar
                          size="sm"
                          name={member.name}
                          color={member.color}
                          emoji={member.avatarEmoji}
                          buddy={member.buddyId ?? null}
                          photoUrl={member.avatarUrl}
                        />
                      </span>
                      {member.name}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <DueButton day={day ?? null} onDayChange={setDay} today={today} weekStart={weekStart} />
        </div>
      </div>
    </div>
  );
}
