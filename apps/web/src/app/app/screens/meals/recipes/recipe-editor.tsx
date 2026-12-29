// recipe-editor.tsx: making or changing a recipe in the app, at `meals/recipes/new` (`/new/manual` after an import) and
// `meals/recipes/<id>/edit`: the form, saved as a new recipe whole or as only what changed. App only.
"use client";

import {
  ApiError,
  importCounts,
  isCorrection,
  newUuidv7,
  type ImportedText,
  type Recipe,
  type RecipePhoto,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useOffline } from "@/lib/connectivity";
import { clearRecipePrefill, peekRecipePrefill } from "@/lib/recipe-prefill";
import { navigate, screenPath } from "@/lib/navigation";
import { useDemoMode } from "@/lib/demo-mode";
import { useAiStatus, useHousehold, useMe, useRecipe } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/document-title";
import { reportEvent } from "@/lib/reports";
import {
  BLANK_DRAFT,
  draftFromPage,
  draftOf,
  newRecipeBody,
  patchBody,
  problemsOf,
  type RecipeDraft,
} from "./editor";
import { CaptionReading } from "./caption-reading";
import { draftText, importCheckedEvent, mayAsk, noteAsked } from "./import-correction";
import { ImportCorrectionAsk, type CorrectionAsk } from "./import-correction-ask";
import { RecipeForm } from "./recipe-form";
import { RecipeNotLoaded } from "./recipe-header";
import { useCreateRecipe, useUpdateRecipe } from "./recipe-writes";

export interface RecipeEditorProps {
  /** The recipe being changed, or undefined for a new one. */
  readonly id: string | undefined;
  /** A line above the form, such as why there's no link field. */
  readonly notice?: ReactNode;
  /** For a new recipe: start from the draft a link import left (`draft.ts`). */
  readonly prefill?: boolean;
}

/**
 * The editor: a form for a new recipe (blank, or from an import's draft), or the recipe's once it has loaded (until
 * then the recipe page's header, with a line saying it's loading or why it didn't). After an import (`?imported=1`),
 * notes say what to check: servings the page didn't give, a photo that couldn't be saved, or that the AI read it from a
 * caption (`ai=1`). A draft from a post's caption offers Read it with AI while AI is on. The first save after a link's
 * import, or of the manual entry it led to, is compared with what the editor opened with (FB-5): a usage event with the
 * counts, and for a correction, while the household doesn't send them by itself, the question whether to send it, at
 * most once a week.
 *
 * Side effects: an upload keeps the cover photo on the server (POST /recipes/photos), which Save links; Save creates
 * the recipe (POST /recipes, with an id minted once per editor) or changes it (PATCH /recipes/:id, only what changed
 * since it opened), then opens it; a draft left by an import is cleared once read.
 */
export function RecipeEditor({ id, notice, prefill = false }: RecipeEditorProps) {
  const t = useTranslations("app.recipes.editor");
  useDocumentTitle(id === undefined ? t("newTitle") : t("editTitle"));
  const recipe = useRecipe(id ?? null);
  if (id === undefined) return <EditorPage recipe={undefined} notice={notice} prefill={prefill} />;
  // The recipe page's header and way back while it loads, or when it can't: gone, no recipe's address, or unavailable.
  if (recipe.data === undefined) {
    return <RecipeNotLoaded surface="app" pending={recipe.isPending} error={recipe.error} />;
  }
  // A key per recipe, so the form starts from it once it has loaded.
  return <EditorPage key={recipe.data.id} recipe={recipe.data} notice={notice} prefill={false} />;
}

/** The form, its checks, and its buttons, for a new recipe or a loaded one. */
function EditorPage({
  recipe,
  notice,
  prefill,
}: {
  readonly recipe: Recipe | undefined;
  readonly notice: ReactNode;
  readonly prefill: boolean;
}) {
  const t = useTranslations("app.recipes.editor");
  const search = useSearchParams();
  const offline = useOffline();
  const create = useCreateRecipe();
  const update = useUpdateRecipe();
  // The recipe as the editor opened it, which a change is worked out against: the live one refetches on change notices,
  // so a favourite or notes changed elsewhere meanwhile would look edited here and be sent back as they were.
  const [base] = useState(recipe);
  // A new recipe's id, minted once, so a save tried again after a lost answer makes one recipe.
  const [newId] = useState(newUuidv7);
  // Manual entry after a link import, here or from the phone app's share page, starts from the page's fields (the host
  // contract in lib/recipe-prefill.ts).
  const [page] = useState(() => (base === undefined && prefill ? peekRecipePrefill() : null));
  const [initial] = useState<RecipeDraft>(() => {
    if (base !== undefined) return draftOf(base);
    return page === null ? BLANK_DRAFT : draftFromPage(page);
  });
  const [draft, setDraft] = useState<RecipeDraft>(initial);
  // A post whose caption the rules couldn't read leaves its link and its caption as notes (AI-6): while AI is on,
  // manual entry offers to read the caption with AI.
  const captionLink =
    recipe === undefined && prefill && initial.notes !== "" && initial.sourceUrl !== ""
      ? initial.sourceUrl
      : null;
  const aiOn = useAiStatus(captionLink !== null).data?.enabled === true;
  useEffect(() => {
    if (prefill) clearRecipePrefill();
  }, [prefill]);
  const imported = recipe !== undefined && search.get("imported") === "1";
  const household = useHousehold().data;
  const member = useMe().data?.member ?? null;
  const demo = useDemoMode();
  // What an import from a link read, as the editor opened with it: its own recipe's, or what manual entry started from.
  // None for a recipe the AI read, whose mistakes are the model's (FB-5).
  const [importRead] = useState<{
    readonly link: string;
    readonly outcome: "imported" | "no_recipe";
    readonly text: ImportedText;
  } | null>(() => {
    if (imported && search.get("ai") !== "1" && base?.sourceUrl != null) {
      return { link: base.sourceUrl, outcome: "imported", text: draftText(initial) };
    }
    if (page !== null && page.sourceUrl !== "") {
      return { link: page.sourceUrl, outcome: "no_recipe", text: draftText(initial) };
    }
    return null;
  });
  const [compared, setCompared] = useState(false);
  const [asking, setAsking] = useState<CorrectionAsk | null>(null);
  const sendsCorrections =
    household?.importReports === true && household.settings.importCorrections;
  // The cover photo as Save will leave it: the recipe's own, one uploaded in its place, or none once removed.
  const [photo, setPhoto] = useState<RecipePhoto | null>(base?.photo ?? null);
  // Problems show once Save has been pressed, not while the first field is being typed.
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState(false);
  const [photoGone, setPhotoGone] = useState(false);
  const pending = create.isPending || update.isPending;
  const problems = tried ? problemsOf(draft) : {};
  const back =
    recipe === undefined
      ? screenPath("app", "meals", "recipes")
      : screenPath("app", "meals", "recipes", recipe.id);

  /**
   * After the first save of an import's recipe: reports how it differed from what was read, and for a correction opens
   * the question whether to send it, when the household doesn't send corrections by itself, the install takes reports,
   * and this person wasn't asked on this device in the last week.
   *
   * Side effects: a `recipe.import_checked` usage event; notes the person as asked.
   *
   * @param recipeId - The recipe saved.
   * @returns True when the question opened, which goes on to the recipe once it's answered.
   */
  function askAboutImport(recipeId: string): boolean {
    if (importRead === null || compared) return false;
    setCompared(true);
    const saved = draftText(draft);
    const counts = importCounts(importRead.text, saved);
    reportEvent(importCheckedEvent(importRead.link, importRead.outcome, counts));
    if (
      !isCorrection(counts) ||
      household?.importReports !== true ||
      household.settings.importCorrections ||
      demo ||
      member === null ||
      !mayAsk(member.id)
    ) {
      return false;
    }
    noteAsked(member.id);
    setAsking({ recipeId, read: importRead.text, saved });
    return true;
  }

  async function save() {
    setTried(true);
    if (Object.keys(problemsOf(draft)).length > 0) return;
    setFailed(false);
    setPhotoGone(false);
    try {
      if (base === undefined) {
        await create.mutateAsync(newRecipeBody(draft, newId, photo?.id ?? null));
        reportEvent({ name: "recipe.imported", fields: { source: "manual" } });
        // Replacing the editor's entry, so Back goes to the box rather than an empty form.
        if (!askAboutImport(newId)) {
          navigate(screenPath("app", "meals", "recipes", newId), { replace: true });
        }
        return;
      }
      const patch = patchBody(base, draft, photo?.id ?? null);
      if (Object.keys(patch).length > 0) await update.mutateAsync({ id: base.id, patch });
      if (!askAboutImport(base.id)) navigate(back, { replace: true });
    } catch (error) {
      // An upload left unsaved for over a day is purged, so it's asked for again rather than failing every Save.
      if (error instanceof ApiError && error.problem.code === "unknown_photo") {
        setPhoto(base?.photo ?? null);
        setPhotoGone(true);
        return;
      }
      setFailed(true);
    }
  }

  return (
    <section aria-labelledby="recipe-editor-title" className="flex max-w-4xl flex-col gap-6">
      <h1 id="recipe-editor-title" className="text-title">
        {recipe === undefined ? t("newTitle") : t("editTitle")}
      </h1>
      {notice}
      {captionLink !== null && aiOn && (
        <CaptionReading link={captionLink} typed={draft !== initial} />
      )}
      {imported && (
        <div role="status" className="flex flex-col gap-1 rounded-card bg-surface-muted px-4 py-3">
          <p className="text-body font-semibold">{t("imported")}</p>
          {search.get("guessed") === "servings" && (
            <p className="text-body text-text-muted">{t("guessedServings")}</p>
          )}
          {search.get("photo") === "failed" && (
            <p className="text-body text-text-muted">{t("photoFailed")}</p>
          )}
          {search.get("ai") === "1" && <p className="text-body text-text-muted">{t("readByAi")}</p>}
        </div>
      )}
      {importRead !== null && sendsCorrections && (
        <p className="text-body text-text-muted">{t("correctionsSent")}</p>
      )}
      {asking !== null && (
        <ImportCorrectionAsk
          ask={asking}
          onDone={() => {
            navigate(screenPath("app", "meals", "recipes", asking.recipeId), { replace: true });
          }}
        />
      )}
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <RecipeForm
          draft={draft}
          onChange={(change) => {
            setDraft((current) => ({ ...current, ...change }));
          }}
          problems={problems}
          photo={photo}
          onPhotoChange={(next) => {
            setPhoto(next);
            setPhotoGone(false);
          }}
          photoDisabled={pending || offline}
        />
        {photoGone && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("photoGone")}
          </p>
        )}
        {failed && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("failed")}
          </p>
        )}
        {offline && (
          <p role="status" className="text-body text-text-muted">
            {t("offline")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" pending={pending} disabled={offline}>
            {pending ? t("saving") : t("save")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              navigate(back, { replace: true });
            }}
          >
            {t("cancel")}
          </Button>
        </div>
      </form>
    </section>
  );
}
