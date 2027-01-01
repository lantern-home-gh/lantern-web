// upload-form.tsx: the upload page's form: the household's name, photos chosen (up to ten at once), a note, and each
// photo sent in turn with its progress, then a thank-you; or a plain line when the link no longer works.
"use client";

import {
  ApiError,
  UPLOAD_NOTE_HEADER,
  apiFetch,
  uploadPageSchema,
  uploadReceivedSchema,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { Bone, LoadingSkeleton } from "@/components/loading-skeletons";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { choosePhotos, NOTHING_CHOSEN, PHOTOS_AT_A_TIME } from "./choose-photos";
import { loadFailure } from "./load-failure";

/** Where a sending stands: choosing, sending one of so many, or finished with what failed. */
type Stage =
  | { readonly kind: "choosing" }
  | { readonly kind: "sending"; readonly at: number; readonly of: number }
  | { readonly kind: "sent"; readonly sent: number; readonly failed: readonly Failure[] };

/** A photo that didn't go, and why in the page's words. */
interface Failure {
  readonly name: string;
  readonly reason: "too_large" | "unsupported" | "too_many" | "no_room" | "gone" | "failed";
}

/**
 * Why a photo didn't go, from the server's refusal.
 *
 * @param error - What sending threw.
 * @returns The reason.
 */
function reasonOf(error: unknown): Failure["reason"] {
  const code = error instanceof ApiError ? error.problem.code : undefined;
  if (code === "file_too_large") return "too_large";
  if (code === "unsupported_file") return "unsupported";
  if (code === "too_many_uploads") return "too_many";
  if (code === "storage_full") return "no_room";
  if (error instanceof ApiError && error.problem.status === 404) return "gone";
  return "failed";
}

/**
 * The form.
 *
 * Network calls: `GET /api/v1/upload/<token>` for the household's name and whether photos wait for approval, which its
 * words say, then one `POST` per photo.
 *
 * @param props - The link's token.
 * @param props.token - From the page's address.
 * @returns The form, the thank-you, or the line saying the link doesn't work.
 */
export function UploadForm({ token }: { readonly token: string }) {
  const t = useTranslations("upload");
  const filesId = useId();
  const noteId = useId();
  // Read on load, and again on Try again: the page lives outside the app's query client.
  const [page, setPage] = useState<
    | { readonly kind: "loading" }
    | { readonly kind: "gone" }
    | { readonly kind: "unavailable" }
    | { readonly household: string; readonly autoApprove: boolean; readonly kind: "open" }
  >({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(uploadPageSchema, `/upload/${encodeURIComponent(token)}`, {
      signal: controller.signal,
    }).then(
      ({ household, autoApprove }) => {
        setPage({ kind: "open", household, autoApprove });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setPage({ kind: loadFailure(error) });
      },
    );
    return () => {
      controller.abort();
    };
  }, [token, attempt]);
  const [chosen, setChosen] = useState(NOTHING_CHOSEN);
  const { photos, leftOut, tooMany } = chosen;
  const [note, setNote] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "choosing" });

  const send = async () => {
    const failed: Failure[] = [];
    // One at a time: a family's phone on a slow connection, and the link's hourly limit, both prefer it.
    for (const [index, file] of photos.entries()) {
      setStage({ kind: "sending", at: index + 1, of: photos.length });
      try {
        await apiFetch(uploadReceivedSchema, `/upload/${encodeURIComponent(token)}`, {
          method: "POST",
          file,
          headers:
            note.trim() === "" ? {} : { [UPLOAD_NOTE_HEADER]: encodeURIComponent(note.trim()) },
        });
      } catch (error) {
        failed.push({ name: file.name, reason: reasonOf(error) });
      }
    }
    setStage({ kind: "sent", sent: photos.length - failed.length, failed });
    setChosen(NOTHING_CHOSEN);
    setNote("");
  };

  const card = "flex w-full max-w-md flex-col gap-4 rounded-card bg-surface p-6 shadow-card";
  if (page.kind === "loading") {
    // The card it will be: the household's name over the photo picker.
    return (
      <section className={card}>
        <LoadingSkeleton label={t("loading")}>
          <Bone className="h-7 w-2/3" />
          <Bone className="h-4 w-full" />
          <Bone className="h-24 w-full rounded-xl" />
        </LoadingSkeleton>
      </section>
    );
  }
  if (page.kind === "unavailable") {
    return (
      <section className={card}>
        <h1 className="text-title">{t("unavailableTitle")}</h1>
        <p className="text-body text-text-muted">{t("unavailable")}</p>
        <Button
          className="self-start"
          onClick={() => {
            setPage({ kind: "loading" });
            setAttempt((count) => count + 1);
          }}
        >
          {t("retry")}
        </Button>
      </section>
    );
  }
  if (page.kind === "gone") {
    return (
      <section className={card}>
        <h1 className="text-title">{t("goneTitle")}</h1>
        <p className="text-body text-text-muted">{t("gone")}</p>
      </section>
    );
  }
  const { household, autoApprove } = page;
  if (stage.kind === "sent") {
    return (
      <section className={card}>
        <h1 className="text-title">{t("thanks")}</h1>
        <p role="status" className="text-body">
          {t(autoApprove ? "sentApproved" : "sent", { count: stage.sent, household })}
        </p>
        {stage.failed.length > 0 && (
          <ul role="alert" className="flex flex-col gap-1 text-body text-member-coral-ink">
            {stage.failed.map((failure) => (
              <li key={failure.name}>{t(`failed.${failure.reason}`, { name: failure.name })}</li>
            ))}
          </ul>
        )}
        <Button
          className="self-start"
          onClick={() => {
            setStage({ kind: "choosing" });
          }}
        >
          {t("more")}
        </Button>
      </section>
    );
  }
  const sending = stage.kind === "sending";
  const ready = photos.length > 0 && !tooMany;
  return (
    <form
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !sending) void send();
      }}
    >
      <h1 className="text-title">{t("title", { household })}</h1>
      <p className="text-body text-text-muted">{t(autoApprove ? "introApproved" : "intro")}</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={filesId} className="text-sm font-medium">
          {t("photos")}
        </label>
        <input
          id={filesId}
          type="file"
          accept="image/*"
          multiple
          disabled={sending}
          aria-invalid={tooMany ? true : undefined}
          aria-describedby={tooMany ? `${filesId}-limit ${filesId}-problem` : `${filesId}-limit`}
          className="text-body"
          onChange={(event) => {
            setChosen(choosePhotos(event.target.files ?? []));
          }}
        />
        <p id={`${filesId}-limit`} className="text-caption text-text-muted">
          {t("limit", { max: PHOTOS_AT_A_TIME })}
        </p>
        {ready && (
          <p className="text-caption text-text-muted">{t("chosen", { count: photos.length })}</p>
        )}
        {leftOut > 0 && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {t("leftOut", { count: leftOut })}
          </p>
        )}
        {tooMany && (
          <p id={`${filesId}-problem`} role="alert" className="text-caption text-member-coral-ink">
            {t("chosenTooMany", { count: photos.length, max: PHOTOS_AT_A_TIME })}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={noteId} className="text-sm font-medium">
          {t("note")}
        </label>
        <Textarea
          id={noteId}
          value={note}
          maxLength={500}
          disabled={sending}
          placeholder={t("notePlaceholder")}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </div>
      <Button type="submit" className="self-start" pending={sending} disabled={!ready}>
        {sending ? t("sending", { at: stage.at, of: stage.of }) : t("send")}
      </Button>
      {sending && (
        <p role="status" className="sr-only">
          {t("sending", { at: stage.at, of: stage.of })}
        </p>
      )}
    </form>
  );
}
