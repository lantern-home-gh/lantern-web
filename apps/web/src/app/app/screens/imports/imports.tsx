// imports.tsx: Import with AI: paste text or choose a PDF or photo for the AI to read, the imports so far, and one import
// while it's read, then its review. Adults and admins, only while AI is on.
"use client";

import {
  AI_FILE_ERROR_CODES,
  ApiError,
  type AiFileError,
  type AiImport,
  type MeResponse,
} from "@app/shared";
import { FileUpIcon, SparklesIcon } from "lucide-react";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { NavList, NavRow } from "@/components/nav-row";
import { SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAiImport, useAiImports, useAiStatus } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { useStartFileImport, useStartImport } from "./import-writes";
import { ImportReview } from "./review";

/**
 * The Imports screen (AI-2): the list and the paste form, or one import.
 *
 * @param props - Who is signed in, and the import in the address.
 * @param props.me - The signed-in person; adults and admins may import.
 * @param props.view - The path below the tab: an import's id, or nothing for the list.
 */
export function ImportsScreen({
  me,
  view,
}: {
  readonly me: MeResponse;
  readonly view: readonly string[];
}) {
  const t = useTranslations("app.imports");
  const role = me.member?.role;
  const allowed = role === "admin" || role === "adult";
  const status = useAiStatus(allowed);
  const [id] = view;
  return (
    <section className="flex flex-col gap-4">
      {id === undefined ? (
        <h1 className="text-title">{t("title")}</h1>
      ) : (
        <ScreenTitle title={t("title")} backTo={appPath("imports")} backLabel={t("back")} />
      )}
      {!allowed ? (
        <p className="text-body text-text-muted">{t("adultsOnly")}</p>
      ) : status.data?.enabled !== true ? (
        // With AI off, nothing here works: the address was typed or kept from before (AI-1).
        status.data !== undefined && <p className="text-body text-text-muted">{t("off")}</p>
      ) : id === undefined ? (
        <>
          <PasteForm />
          <FileForm vision={status.data.vision} />
          <ImportList />
        </>
      ) : (
        <ImportState id={id} />
      )}
    </section>
  );
}

// Pasting text and starting an import, which opens it at once to follow it being read.
function PasteForm() {
  const t = useTranslations("app.imports");
  const start = useStartImport();
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const fieldId = useId();
  return (
    <SettingsSection title={t("paste")} description={t("pasteDescription")}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFailed(false);
          start.mutate(
            { text: text.trim() },
            {
              onSuccess: (started) => {
                setText("");
                navigate(appPath("imports", started.id));
              },
              onError: () => {
                setFailed(true);
              },
            },
          );
        }}
      >
        <Field>
          <FieldLabel htmlFor={fieldId}>{t("text")}</FieldLabel>
          <Textarea
            id={fieldId}
            rows={8}
            value={text}
            aria-describedby={`${fieldId}-description`}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <FieldDescription id={`${fieldId}-description`}>{t("textHint")}</FieldDescription>
        </Field>
        {failed && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("startFailed")}
          </p>
        )}
        <Button
          type="submit"
          className="self-start"
          pending={start.isPending}
          disabled={text.trim() === ""}
        >
          <SparklesIcon />
          {start.isPending ? t("starting") : t("start")}
        </Button>
      </form>
    </SettingsSection>
  );
}

/** The largest file the server takes, checked here first so a large photo isn't sent only to be refused. */
export const FILE_LIMIT = 10 * 1024 * 1024;

/**
 * Choosing a PDF or a photo and starting an import of it, which opens it at once, as a pasted one does. Photos are
 * offered only while the model reads images: Lantern has no OCR of its own (docs/decisions/838-photos-need-vision.md).
 *
 * @param props - What the model reads.
 * @param props.vision - Whether it reads images.
 */
function FileForm({ vision }: { readonly vision: boolean }) {
  const t = useTranslations("app.imports");
  const start = useStartFileImport();
  const [file, setFile] = useState<File | null>(null);
  const [failure, setFailure] = useState<AiFileError | "startFailed" | null>(null);
  const fieldId = useId();
  // The browser's picker narrows to these; the server still judges the file by its first bytes.
  const accept = vision
    ? "application/pdf,image/jpeg,image/png,image/webp,image/gif"
    : "application/pdf";
  return (
    <SettingsSection
      title={t("file")}
      description={vision ? t("fileDescription") : t("fileDescriptionPdf")}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (file === null) return;
          if (file.size > FILE_LIMIT) {
            setFailure("file_too_large");
            return;
          }
          setFailure(null);
          start.mutate(
            { file },
            {
              onSuccess: (started) => {
                navigate(appPath("imports", started.id));
              },
              onError: (error) => {
                const code = error instanceof ApiError ? error.problem.code : undefined;
                setFailure(AI_FILE_ERROR_CODES.find((known) => known === code) ?? "startFailed");
              },
            },
          );
        }}
      >
        <Field>
          <FieldLabel htmlFor={fieldId}>{t("chooseFile")}</FieldLabel>
          <Input
            id={fieldId}
            type="file"
            accept={accept}
            onChange={(event) => {
              setFailure(null);
              setFile(event.target.files?.[0] ?? null);
            }}
          />
        </Field>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {failure === "startFailed" ? t("startFailed") : t(`fileFailed.${failure}`)}
          </p>
        )}
        <Button
          type="submit"
          className="self-start"
          pending={start.isPending}
          disabled={file === null}
        >
          <FileUpIcon />
          {start.isPending ? t("uploading") : t("startFile")}
        </Button>
      </form>
    </SettingsSection>
  );
}

/**
 * An import's state in words: being read, ready with how much it proposes, failed with why, or applied.
 *
 * @returns The wording.
 */
function useStateText(): (item: AiImport) => string {
  const t = useTranslations("app.imports");
  return (item) => {
    if (item.status === "failed") return t(`failed.${item.errorCode ?? "ai_bad_response"}`);
    if (item.status !== "ready" || item.proposals === null) return t(`status.${item.status}`);
    const { events, listItems, meals } = item.proposals;
    return t("proposed", { events: events.length, items: listItems.length, meals: meals.length });
  };
}

// The imports so far, newest first, each opening its own state.
function ImportList() {
  const t = useTranslations("app.imports");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const imports = useAiImports(true);
  const stateText = useStateText();
  const previewOf = usePreview();
  if (imports.data === undefined || imports.data.length === 0) return null;
  return (
    <SettingsSection title={t("earlier")}>
      <NavList>
        {imports.data.map((item) => (
          <NavRow
            key={item.id}
            href={appPath("imports", item.id)}
            onNavigate={navigate}
            description={`${item.createdAt.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", timeZone })} · ${stateText(item)}`}
          >
            <span className="line-clamp-1">{previewOf(item)}</span>
          </NavRow>
        ))}
      </NavList>
    </SettingsSection>
  );
}

/**
 * What a list row calls an import: the start of its text, or what kind of file it was, as a photo keeps no text and a
 * PDF has none until it is read.
 *
 * @returns The wording.
 */
function usePreview(): (item: AiImport) => string {
  const t = useTranslations("app.imports");
  return (item) => {
    if (item.preview !== "") return item.preview;
    return item.inputType === "pdf" || item.inputType === "image"
      ? t(`kind.${item.inputType}`)
      : "";
  };
}

// One import while it's read, its review once ready (review.tsx), and what came of it otherwise.
function ImportState({ id }: { readonly id: string }) {
  const t = useTranslations("app.imports");
  const item = useAiImport(id);
  const stateText = useStateText();
  const previewOf = usePreview();
  if (item.isError) return <p className="text-body text-text-muted">{t("gone")}</p>;
  if (item.data === undefined) return null;
  if (item.data.status === "ready" && item.data.proposals !== null) {
    return <ImportReview key={id} id={id} proposals={item.data.proposals} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-body font-semibold">
        {stateText(item.data)}
      </p>
      <blockquote className="line-clamp-6 border-l-2 border-border pl-3 text-body whitespace-pre-line text-text-muted">
        {previewOf(item.data)}
      </blockquote>
    </div>
  );
}
