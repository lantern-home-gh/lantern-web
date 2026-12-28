// receipt.tsx: receipts on the budget's screens: the Transactions page's Receipt button, which has the AI read a
// receipt into a new transaction, and in a transaction's editor its receipt shown, or a receipt added and read.
"use client";

import {
  AI_FILE_ERROR_CODES,
  ApiError,
  apiEndpoint,
  type AiFileError,
  type SpendingProposal,
} from "@app/shared";
import { ReceiptIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { FocusableButton } from "@/components/focusable-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { useOffline } from "@/lib/connectivity";
import { useAiImport, useAiStatus } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { useStartFileImport } from "../imports/import-writes";
import { FILE_LIMIT } from "../imports/imports";
import { useStartReceiptRead } from "./budget-writes";
import { receiptFileType } from "./receipt-suggestions";

/**
 * The Receipt button on the Transactions page's toolbar (BUD-8), shown only while AI is on: a PDF always, a photo only
 * while the model reads images, as the Imports screen offers them. The chosen file starts an AI import, and the page
 * follows it to its review, where the spending is checked before it's added.
 *
 * Side effects: uploads the file (`POST /ai/imports/file`) and navigates to the import.
 */
export function ReceiptButton() {
  const t = useTranslations("app.budget.quickAdd");
  const imports = useTranslations("app.imports");
  const status = useAiStatus(true);
  const start = useStartFileImport();
  const inputRef = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<AiFileError | "startFailed" | null>(null);
  if (status.data?.enabled !== true) return null;
  // The picker narrows to these; the server still judges the file by its first bytes.
  const accept = status.data.vision
    ? "application/pdf,image/jpeg,image/png,image/webp,image/gif"
    : "application/pdf";
  const send = (file: File) => {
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
  };
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared, so choosing the same file again after a failure sends it again.
          if (inputRef.current !== null) inputRef.current.value = "";
          if (file !== undefined) send(file);
        }}
      />
      <FocusableButton
        type="button"
        variant="outline"
        disabled={start.isPending}
        onClick={() => {
          inputRef.current?.click();
        }}
      >
        <ReceiptIcon />
        {start.isPending ? imports("uploading") : t("receipt")}
      </FocusableButton>
      {failure !== null && (
        <p role="alert" className="basis-full text-caption text-member-coral-ink">
          {failure === "startFailed" ? imports("startFailed") : imports(`fileFailed.${failure}`)}
        </p>
      )}
    </>
  );
}

/**
 * The receipt's address on the API.
 *
 * @param entryId - The transaction.
 * @returns Its path, relative to the page's origin.
 */
function receiptPath(entryId: string): string {
  return `/api/v1/budget/entries/${entryId}/receipt`;
}

/**
 * Fetches a transaction's receipt: with the page's cookies in a browser, and with the app's token from the phone app,
 * whose images and documents can't carry it (the route isn't a media route, so a media ticket doesn't open it).
 *
 * @param entryId - The transaction.
 * @param signal - Cancels the request.
 * @returns The receipt, typed as the server judged it.
 * @throws Error for an answer other than 200.
 */
async function fetchReceipt(entryId: string, signal: AbortSignal): Promise<Blob> {
  const endpoint = apiEndpoint();
  const response = await fetch(`${endpoint?.baseUrl ?? ""}${receiptPath(entryId)}`, {
    signal,
    // SECURITY: never the page's cookies to another server; the token is what proves who's asking there.
    credentials: endpoint === null ? "same-origin" : "omit",
    headers: endpoint === null ? {} : { Authorization: `Bearer ${endpoint.token()}` },
  });
  if (!response.ok) throw new Error(`The receipt answered ${String(response.status)}.`);
  return response.blob();
}

/**
 * A transaction's receipt in its editor (BUD-8): Show the receipt, which shows it in place, a photo as an image and a
 * PDF in a frame, and in a browser a link that opens it in a tab of its own.
 *
 * @param props - The transaction.
 * @param props.entryId - Its id; it has a receipt.
 */
export function ReceiptView({ entryId }: { readonly entryId: string }) {
  const t = useTranslations("app.budget.editor");
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          aria-expanded={shown}
          onClick={() => {
            setShown(!shown);
          }}
        >
          <ReceiptIcon />
          {shown ? t("hideReceipt") : t("showReceipt")}
        </Button>
        {/* The phone app has no cookies to send with a plain link, so it shows the receipt in place only. */}
        {apiEndpoint() === null && (
          <a
            href={receiptPath(entryId)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "ghost" })}
          >
            {t("openReceipt")}
          </a>
        )}
      </div>
      {shown && <ReceiptFile entryId={entryId} />}
    </div>
  );
}

/**
 * The receipt itself, fetched as it's shown, and its object address revoked when it goes.
 *
 * @param props - The transaction.
 * @param props.entryId - Its id.
 */
function ReceiptFile({ entryId }: { readonly entryId: string }) {
  const t = useTranslations("app.budget.editor");
  const [file, setFile] = useState<{ url: string; image: boolean } | "failed" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | null = null;
    // NOTE: fetched here rather than through a query, since the query cache is kept in IndexedDB and a receipt's bytes
    // (card digits, an address) shouldn't be.
    fetchReceipt(entryId, controller.signal).then(
      (blob) => {
        url = URL.createObjectURL(blob);
        setFile({ url, image: blob.type.startsWith("image/") });
      },
      () => {
        if (!controller.signal.aborted) setFile("failed");
      },
    );
    return () => {
      controller.abort();
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [entryId]);
  if (file === null) {
    // A skeleton of the receipt while its file comes, as an image waiting to load is (LoadingImage, #1956).
    return (
      <div role="status" className="loading-pulse h-48 w-full max-w-xs rounded-card">
        <span className="sr-only">{t("loadingReceipt")}</span>
      </div>
    );
  }
  if (file === "failed") {
    return (
      <p role="alert" className="text-caption text-member-coral-ink">
        {t("receiptFailed")}
      </p>
    );
  }
  // SECURITY: the blob keeps the type the server judged from the file's bytes (a PDF or an image), and a blob is
  // never sniffed, so neither can render as a page.
  return file.image ? (
    // eslint-disable-next-line @next/next/no-img-element -- a receipt's object address, fetched with the person's own credentials; Lantern makes no rendition of it
    <img
      src={file.url}
      alt={t("receiptAlt")}
      className="max-h-96 self-start rounded-card border border-border object-contain"
    />
  ) : (
    <iframe
      src={file.url}
      title={t("receiptAlt")}
      className="h-96 w-full rounded-card border border-border"
    />
  );
}

/** A file chosen in a saved transaction's editor to be its receipt, kept only by Save (BUD-8, #2040). */
export interface ChosenReceipt {
  /** The file, typed by its first bytes. */
  readonly file: Blob;
  /** Its object address, for the preview; revoked once it's no longer chosen. */
  readonly url: string;
  /** True for a photo, false for a PDF. */
  readonly image: boolean;
  /** The AI's read of it once started, or null while none was. */
  readonly readId: string | null;
  /** True when a read couldn't start, so the receipt is kept without suggestions. */
  readonly unread: boolean;
}

/**
 * Add a receipt… in a saved transaction's editor, for its payer (BUD-8, #2040): a PDF or a photo up to 10 MB, judged by
 * its first bytes and shown in the editor, and Don't add it. With AI on, the file is sent to be read as it's chosen (a
 * photo only while the model reads images), so the editor can offer what it says; the receipt itself is kept only by
 * Save. Online only.
 *
 * Side effects: on choosing, with AI on, uploads the file to be read (`POST /budget/entries/:id/receipt/read`).
 *
 * @param props - The transaction and the file chosen.
 * @param props.entryId - The transaction.
 * @param props.hasReceipt - Whether it has a receipt, which a chosen file replaces.
 * @param props.chosen - The file chosen, or null.
 * @param props.onChoose - Sets or clears the file chosen.
 * @param props.buttonRef - The Add a receipt… button, which takes the focus back when the suggestions close.
 */
export function ReceiptPicker({
  entryId,
  hasReceipt,
  chosen,
  onChoose,
  buttonRef,
}: {
  readonly entryId: string;
  readonly hasReceipt: boolean;
  readonly chosen: ChosenReceipt | null;
  readonly onChoose: Dispatch<SetStateAction<ChosenReceipt | null>>;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations("app.budget.editor");
  const imports = useTranslations("app.imports");
  const offline = useOffline();
  const status = useAiStatus(true);
  const startRead = useStartReceiptRead();
  const inputRef = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<AiFileError | null>(null);
  const url = chosen?.url;
  useEffect(
    () => () => {
      if (url !== undefined) URL.revokeObjectURL(url);
    },
    [url],
  );

  const choose = async (file: File) => {
    setFailure(null);
    if (file.size > FILE_LIMIT) {
      setFailure("file_too_large");
      return;
    }
    const type = receiptFileType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (type === null) {
      setFailure("unsupported_file");
      return;
    }
    // SECURITY: the preview is the file retyped by its own bytes, so it's only ever drawn as a PDF or an image, never as
    // a page, whatever its name or the browser's guess says.
    const blob = new Blob([file], { type });
    const address = URL.createObjectURL(blob);
    onChoose({
      file: blob,
      url: address,
      image: type !== "application/pdf",
      readId: null,
      unread: false,
    });
    const ai = status.data;
    if (ai?.enabled !== true || (type !== "application/pdf" && !ai.vision)) return;
    const mark = (change: Partial<ChosenReceipt>) => {
      // Only the file still chosen: one replaced meanwhile has a read of its own, or none.
      onChoose((now) => (now?.url === address ? { ...now, ...change } : now));
    };
    startRead.mutate(
      { entryId, file: blob },
      {
        onSuccess: (started) => {
          mark({ readId: started.id });
        },
        onError: () => {
          mark({ unread: true });
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared, so choosing the same file again after Don't add it chooses it again.
          if (inputRef.current !== null) inputRef.current.value = "";
          if (file !== undefined) void choose(file);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <FocusableButton
          ref={buttonRef}
          type="button"
          variant="outline"
          disabled={offline}
          onClick={() => {
            inputRef.current?.click();
          }}
        >
          <ReceiptIcon />
          {chosen !== null
            ? t("chooseAnotherReceipt")
            : hasReceipt
              ? t("replaceReceipt")
              : t("addReceipt")}
        </FocusableButton>
        {chosen !== null && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onChoose(null);
              buttonRef.current?.focus();
            }}
          >
            {t("removeChosen")}
          </Button>
        )}
      </div>
      {offline && <p className="text-caption text-text-muted">{t("receiptOffline")}</p>}
      {failure !== null && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {imports(`fileFailed.${failure}`)}
        </p>
      )}
      {chosen !== null && (
        <>
          {chosen.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- the person's own file, shown before it's sent; Lantern makes no rendition of it
            <img
              src={chosen.url}
              alt={t("chosenAlt")}
              className="max-h-96 self-start rounded-card border border-border object-contain"
            />
          ) : (
            <iframe
              src={chosen.url}
              title={t("chosenAlt")}
              className="h-96 w-full rounded-card border border-border"
            />
          )}
          <p className="text-caption text-text-muted">
            {hasReceipt ? t("receiptReplaces") : t("receiptChosen")}
          </p>
          {chosen.unread && (
            <p role="status" className="text-caption text-text-muted">
              {t("receiptUnread")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The AI's read of a receipt chosen in the editor (BUD-8, #2040), followed until it's done (its `ai_import` notices
 * refresh it): Reading the receipt… meanwhile, the receipt's first spending once read, or a line saying it couldn't be
 * read, when the receipt is still kept by Save.
 *
 * @param props - The read and what's drawn from it.
 * @param props.readId - The import that reads it.
 * @param props.children - Draws the suggestions from what the receipt says.
 */
export function ReceiptRead({
  readId,
  children,
}: {
  readonly readId: string;
  readonly children: (spending: SpendingProposal) => ReactNode;
}) {
  const t = useTranslations("app.budget.editor");
  const read = useAiImport(readId);
  const status = read.data?.status;
  const spending = read.data?.proposals?.spending[0];
  if (status === "ready" && spending !== undefined) return children(spending);
  const reading =
    !read.isError && (status === undefined || status === "queued" || status === "running");
  return (
    <p role="status" className="text-caption text-text-muted">
      {reading ? t("readingReceipt") : t("receiptUnread")}
    </p>
  );
}
