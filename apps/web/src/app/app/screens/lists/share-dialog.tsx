// share-dialog.tsx: sharing a list. Where the browser has a share sheet, the list goes to it as text; elsewhere this
// dialog shows the text to copy, and the list as a Markdown or text file from /api/v1/lists/:id/export.
"use client";

import { dueWhen, listFileName, renderList } from "@app/shared";
import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { copyText } from "@/lib/clipboard";
import type { ListView } from "@/lib/offline-lists";
import { useHousehold, useMembers } from "@/lib/queries";
import { saveText } from "@/lib/save-file";
import { useFormatQuantity } from "@/lib/use-format-quantity";

/**
 * A list as text in the reader's words, its unchecked items only: what someone shopping from it needs.
 *
 * @returns A function from a list, and plain text or Markdown (plain by default), to its text.
 */
export function useListText(): (list: ListView, format?: "text" | "markdown") => string {
  const aisles = useTranslations("lists.aisles");
  const words = useTranslations("lists");
  const locale = useLocale();
  const members = useMembers();
  // Due times on the household's clock, as the To-dos page shows them, whatever the locale's own.
  const timeFormat = useHousehold().data?.timeFormat ?? "h12";
  const formatQuantity = useFormatQuantity();
  return (list, format = "text") =>
    renderList(list, list.items, {
      format,
      includeChecked: false,
      labels: {
        aisle: (aisle) => aisles(aisle),
        // The text leaves Lantern, so a plain space between the number and the unit, as the export's (#413).
        quantity: (item) =>
          formatQuantity(item.quantity, null, item.unit).replaceAll("\u00a0", " "),
        assignee: (id) => members.data?.find((member) => member.id === id)?.name ?? null,
        due: (item) => {
          const when = dueWhen(item, locale, timeFormat);
          return when === null ? "" : words("due", { when });
        },
      },
    });
}

/**
 * Shares a list: the browser's share sheet when it has one, otherwise the dialog.
 *
 * @param list - The list.
 * @param text - Its text, from {@link useListText}.
 * @param openDialog - Opens the dialog, for a browser without a share sheet.
 */
export function shareList(list: ListView, text: string, openDialog: () => void): void {
  const { share } = navigator as Partial<Navigator>;
  // Dismissing the sheet rejects with AbortError, which is no failure.
  if (share === undefined) openDialog();
  else share.call(navigator, { title: list.name, text }).catch(() => undefined);
}

/**
 * The share dialog, open while a list is given.
 *
 * @param props - The list and how to close.
 * @param props.list - The list, or null while closed.
 * @param props.text - Its text, from {@link useListText}.
 * @param props.markdown - The same as Markdown, for its download.
 * @param props.onClose - Called when the dialog is dismissed.
 */
export function ShareDialog({
  list,
  text,
  markdown,
  onClose,
}: {
  readonly list: ListView | null;
  readonly text: string;
  readonly markdown: string;
  readonly onClose: () => void;
}) {
  const t = useTranslations("app.lists.shareDialog");
  const [copied, setCopied] = useState(false);
  // Made here from the text the dialog already shows, so they save the same in the phone app and the demo (#1399).
  const download = (format: "markdown" | "text") => {
    if (list === null) return;
    saveText(
      listFileName(list.name, format),
      format === "markdown" ? markdown : text,
      format === "markdown" ? "text/markdown" : "text/plain",
    );
  };
  return (
    <ResponsiveDialog
      open={list !== null}
      onOpenChange={(open) => {
        if (open) return;
        setCopied(false);
        onClose();
      }}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{t("title", { name: list?.name ?? "" })}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t("description")}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-3">
        <Textarea readOnly rows={8} value={text} aria-label={t("preview")} className="text-sm" />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              // The clipboard needs a secure context (HTTPS or localhost); elsewhere the text above is selectable.
              void copyText(text).then(setCopied);
            }}
          >
            {copied ? (
              <CheckIcon data-icon="inline-start" />
            ) : (
              <CopyIcon data-icon="inline-start" />
            )}
            {copied ? t("copied") : t("copy")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              download("markdown");
            }}
          >
            <DownloadIcon data-icon="inline-start" />
            {t("markdown")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              download("text");
            }}
          >
            <DownloadIcon data-icon="inline-start" />
            {t("text")}
          </Button>
        </div>
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
