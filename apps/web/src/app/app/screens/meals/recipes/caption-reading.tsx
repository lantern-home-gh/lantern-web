// caption-reading.tsx: Read it with AI, on manual entry after a post whose caption the rules couldn't read: the
// offer, the wait, and where the saved recipe opens.

// Online only, and only while AI is on; the editor decides when to show it.
"use client";

import { AI_ERROR_CODES, ApiError, RECIPE_IMPORT_ERROR_CODES } from "@app/shared";
import { SparklesIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useOffline } from "@/lib/connectivity";
import { navigate, screenPath } from "@/lib/navigation";
import { reportEvent } from "@/lib/reports";
import { ConfirmDialog } from "../../family/dialogs";
import { useReadWithAi } from "./recipe-writes";

/**
 * The offer to read the caption with AI. The recipe is saved straight away and opens in its editor with a note to
 * check it; anything typed here is replaced, so a form already changed asks first.
 *
 * Side effects: POST /recipes/import-url/ai, then navigates to the saved recipe's editor.
 *
 * @param props - The post's link, and whether the form has changed since it opened.
 * @param props.link - The TikTok, Instagram, Facebook, or YouTube post the draft came from.
 * @param props.typed - Whether anything has been typed, which the saved recipe would replace.
 * @returns The panel.
 */
export function CaptionReading({
  link,
  typed,
}: {
  readonly link: string;
  readonly typed: boolean;
}) {
  const t = useTranslations("app.recipes.captionAi");
  const importFailures = useTranslations("app.recipes.import.failures");
  const aiFailures = useTranslations("app.imports.failed");
  const offline = useOffline();
  const read = useReadWithAi();
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  /**
   * The words for a refusal: the import's own, AI's, or a general one.
   *
   * @param code - The problem's code, if any.
   * @returns The words.
   */
  const wordsFor = (code: string | undefined): string => {
    const imported = RECIPE_IMPORT_ERROR_CODES.find((candidate) => candidate === code);
    if (imported !== undefined) return importFailures(imported);
    const ai = code === "ai_off" ? code : AI_ERROR_CODES.find((candidate) => candidate === code);
    return ai === undefined ? t("failed") : aiFailures(ai);
  };

  const run = async () => {
    setFailure(null);
    try {
      const result = await read.mutateAsync({ url: link });
      if (result.status === "imported") {
        reportEvent({ name: "recipe.imported", fields: { source: "ai-caption" } });
        const notes = new URLSearchParams({ imported: "1", ai: "1" });
        if (result.servingsGuessed) notes.set("guessed", "servings");
        if (result.photo === "failed") notes.set("photo", "failed");
        navigate(`${screenPath("app", "meals", "recipes", result.recipe.id, "edit")}?${notes}`, {
          replace: true,
        });
      } else if (result.status === "exists") {
        toast(t("exists", { title: result.recipe.title }));
        navigate(screenPath("app", "meals", "recipes", result.recipe.id), { replace: true });
      } else {
        setFailure(t("failed"));
      }
    } catch (error) {
      setFailure(wordsFor(error instanceof ApiError ? error.problem.code : undefined));
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-card bg-surface-muted px-4 py-3">
      <p className="text-body">{t("offer")}</p>
      <Button
        variant="outline"
        className="self-start"
        pending={read.isPending}
        disabled={offline}
        onClick={() => {
          if (typed) setConfirming(true);
          else void run();
        }}
      >
        <SparklesIcon data-icon="inline-start" />
        {read.isPending ? t("reading") : t("read")}
      </Button>
      {read.isPending && (
        <p role="status" className="text-body text-text-muted">
          {t("wait")}
        </p>
      )}
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {failure}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("replaceTitle")}
        description={t("replaceDescription")}
        confirmLabel={t("read")}
        onConfirm={() => {
          // The reading can take minutes; the dialog closes and the panel shows the wait.
          void run();
          return Promise.resolve();
        }}
      />
    </div>
  );
}
