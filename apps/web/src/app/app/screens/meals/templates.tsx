// templates.tsx: the household's template weeks in the app, at `meals/templates`: each with how many meals it holds,
// renamed in a dialog or deleted after a confirmation. App only; Save week as template in the Plan menu makes them.
"use client";

import type { MealTemplate } from "@app/shared";
import { ChevronLeftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingRows } from "@/components/loading-skeletons";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { withDateParam } from "@/lib/date-param";
import { navigate, screenPath } from "@/lib/navigation";
import { useMealTemplates } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/document-title";
import { focusRowProps, focusTargetAfter } from "@/lib/use-focus-handoff";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { useDeleteTemplate, useRenameTemplate } from "./plan-writes";

export interface TemplateRowProps {
  /** The key the page hands the focus to the row by (`focusRowProps`) as another row is deleted. */
  readonly focusKey?: string;
  readonly name: string;
  /** How many meals it holds. */
  readonly meals: number;
  readonly onRename: () => void;
  /** Deletes it; no Delete button without it. */
  readonly onDelete?: () => void;
}

/** A template: its name and meal count, with Rename and Delete named for it. */
export function TemplateRow({ focusKey, name, meals, onRename, onDelete }: TemplateRowProps) {
  const t = useTranslations("app.meals.templates");
  return (
    <li
      {...(focusKey === undefined ? {} : focusRowProps(focusKey))}
      className="flex flex-wrap items-center gap-3 py-3"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-semibold">{name}</span>
        <span className="text-caption text-text-muted">{t("meals", { count: meals })}</span>
      </div>
      <Button
        variant="outline"
        size="sm"
        aria-label={t("renameLabel", { name })}
        onClick={onRename}
      >
        {t("rename")}
      </Button>
      {onDelete !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          className="text-member-coral-ink"
          aria-label={t("deleteLabel", { name })}
          onClick={onDelete}
        >
          {t("delete")}
        </Button>
      )}
    </li>
  );
}

/**
 * The page: the templates by name, and the dialogs that rename and delete them.
 *
 * Side effects: Rename sends the new name (PATCH /meal-templates/:id); Delete, after a confirmation, deletes it
 * (DELETE /meal-templates/:id) and hands the focus to the template beside it, or the page's heading.
 */
export function TemplatesPage({ canDelete }: { readonly canDelete: boolean }) {
  const t = useTranslations("app.meals.templates");
  useDocumentTitle(t("title"));
  // The week the page was opened from (`?date=`), which Week leads back to.
  const search = useSearchParams();
  const templates = useMealTemplates(true);
  const rename = useRenameTemplate();
  const remove = useDeleteTemplate();
  // The template being renamed, and a key per opening so the field starts from its name.
  const [renaming, setRenaming] = useState<{ template: MealTemplate; key: number } | null>(null);
  const [name, setName] = useState("");
  const [missing, setMissing] = useState(false);
  // The template being deleted outlives its dialog's open state, so the closing dialog keeps its words.
  const [deleting, setDeleting] = useState<MealTemplate | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // The template deleted, with the list's order before, so the focus can go to the template beside it as the question
  // closes: the Delete that opened it leaves with its row (#1396). With none left, the heading takes it.
  const deletedRef = useRef<{ readonly before: readonly string[]; readonly id: string } | null>(
    null,
  );
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const besideDeleted = () => {
    const deleted = deletedRef.current;
    if (deleted === null) return null;
    const section = sectionRef.current;
    return (
      (section === null ? null : focusTargetAfter(section, deleted.before, deleted.id)) ??
      headingRef.current
    );
  };

  return (
    <section
      ref={sectionRef}
      aria-labelledby="templates-title"
      className="flex max-w-2xl flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h1
          ref={headingRef}
          id="templates-title"
          tabIndex={-1}
          className="rounded-sm text-title outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("title")}
        </h1>
        <Button
          variant="ghost"
          className="font-bold text-primary"
          onClick={() => {
            navigate(withDateParam(screenPath("app", "meals"), search));
          }}
        >
          <ChevronLeftIcon data-icon="inline-start" />
          {t("back")}
        </Button>
      </div>
      {templates.data === undefined ? (
        templates.isPending ? (
          <LoadingRows label={t("loading")} rows={3} />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : templates.data.length === 0 ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        <ul aria-label={t("title")} className="flex flex-col divide-y divide-border">
          {templates.data.map((template) => (
            <TemplateRow
              key={template.id}
              focusKey={template.id}
              name={template.name}
              meals={template.entries.length}
              onRename={() => {
                setName(template.name);
                setMissing(false);
                setRenaming((current) => ({ template, key: (current?.key ?? 0) + 1 }));
              }}
              onDelete={
                canDelete
                  ? () => {
                      setDeleting(template);
                      setDeleteOpen(true);
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      <DialogPresence>
        {renaming !== null && (
          <FormDialog
            key={renaming.key}
            open
            onOpenChange={(open) => {
              if (!open) setRenaming(null);
            }}
            title={t("renameTitle")}
            description={t("renameDescription", { name: renaming.template.name })}
            submitLabel={t("renameSubmit")}
            validate={() => {
              setMissing(name.trim() === "");
              return name.trim() !== "";
            }}
            onSubmit={async () => {
              await rename.mutateAsync({ id: renaming.template.id, name: name.trim() });
            }}
          >
            <TextField
              label={t("name")}
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
              error={missing ? t("nameRequired") : undefined}
            />
          </FormDialog>
        )}
      </DialogPresence>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("deleteTitle")}
        description={t("deleteDescription", { name: deleting?.name ?? "" })}
        confirmLabel={t("delete")}
        focusAfterConfirm={besideDeleted}
        onConfirm={async () => {
          if (deleting === null) return;
          deletedRef.current = {
            before: (templates.data ?? []).map((template) => template.id),
            id: deleting.id,
          };
          try {
            await remove.mutateAsync({ id: deleting.id });
          } catch (error) {
            deletedRef.current = null;
            throw error;
          }
        }}
      />
    </section>
  );
}
