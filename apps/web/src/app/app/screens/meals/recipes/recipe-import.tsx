// recipe-import.tsx: adding a recipe from a link in the app, at `meals/recipes/new` while an admin has turned import
// on: paste a link, and the recipe is read, saved, and opened in the editor to check over.
"use client";

import {
  ApiError,
  RECIPE_IMPORT_ERROR_CODES,
  type RecipeImportErrorCode,
  type RecipeImportResult,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useOffline } from "@/lib/connectivity";
import { navigate, screenPath } from "@/lib/navigation";
import { useHousehold, useMe } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/document-title";
import { putRecipePrefill, RECIPE_PREFILL_PATH } from "@/lib/recipe-prefill";
import { reportEvent } from "@/lib/reports";
import { linkImportEvent } from "@/lib/report-events";
import { RecipeEditor } from "./recipe-editor";
import { useImportRecipe } from "./recipe-writes";

/** Why an import failed, for its message: one of the API's codes, or the server or network failing. */
export type ImportFailure = RecipeImportErrorCode | "unavailable";

/** The failures where typing the recipe in is the way forward, so their message offers it. */
const OFFER_MANUAL: ReadonlySet<ImportFailure> = new Set([
  "forbidden",
  "rate_limited",
  "timeout",
  "unreachable",
]);

export interface RecipeLinkFormProps {
  readonly link: string;
  readonly onLinkChange: (link: string) => void;
  /** Imports a link: the field's, or one just pasted into it. */
  readonly onImport: (link: string) => void;
  readonly pending: boolean;
  readonly failure: ImportFailure | null;
  readonly offline: boolean;
  /** Opens the editor to type the recipe in. */
  readonly onManual: () => void;
}

/** The link field and its button, the progress or failure line, and the way to type the recipe in instead. */
export function RecipeLinkForm({
  link,
  onLinkChange,
  onImport,
  pending,
  failure,
  offline,
  onManual,
}: RecipeLinkFormProps) {
  const t = useTranslations("app.recipes.import");
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onImport(link);
        }}
      >
        <Field>
          <FieldLabel htmlFor={id}>{t("link")}</FieldLabel>
          <div className="flex flex-wrap gap-2">
            <Input
              id={id}
              type="url"
              value={link}
              placeholder="https://"
              aria-describedby={`${id}-hint`}
              className="min-w-0 flex-[1_1_16rem]"
              disabled={pending}
              onChange={(event) => {
                onLinkChange(event.target.value);
              }}
              onPaste={(event) => {
                // A pasted link is all there is to do, so it goes at once.
                const pasted = event.clipboardData.getData("text").trim();
                if (pasted === "" || offline) return;
                event.preventDefault();
                onLinkChange(pasted);
                onImport(pasted);
              }}
            />
            <Button type="submit" pending={pending} disabled={offline || link.trim() === ""}>
              {t("get")}
            </Button>
          </div>
          <FieldDescription id={`${id}-hint`}>{t("hint")}</FieldDescription>
        </Field>
      </form>
      {pending && (
        <p role="status" className="text-body text-text-muted">
          {t("pending")}
        </p>
      )}
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t(`failures.${failure}`)}
          {OFFER_MANUAL.has(failure) && (
            <>
              {" "}
              <Button variant="link" className="h-auto p-0 align-baseline" onClick={onManual}>
                {t("byHand")}
              </Button>
            </>
          )}
        </p>
      )}
      {offline && (
        <p role="status" className="text-body text-text-muted">
          {t("offline")}
        </p>
      )}
      <p className="text-body text-text-muted">{t("noRecipeNote")}</p>
      <Button variant="outline" className="self-start" onClick={onManual}>
        {t("manual")}
      </Button>
    </div>
  );
}

/** The line above the editor while import is off: where an admin turns it on, or that an admin can. */
export function ImportOffNotice({ isAdmin }: { readonly isAdmin: boolean }) {
  const t = useTranslations("app.recipes.import");
  return (
    <p className="rounded-card bg-surface-muted px-4 py-3 text-body">
      {isAdmin ? t("offAdmin") : t("offOthers")}
    </p>
  );
}

/**
 * `meals/recipes/new`: the link form while an admin has turned import on; otherwise the editor, under a line saying
 * how import is turned on.
 */
export function AddRecipe() {
  const t = useTranslations("app.recipes.import");
  const household = useHousehold();
  const me = useMe();
  // Set when the server answers that import is off: an admin turned it off after this page loaded.
  const [refused, setRefused] = useState(false);
  if (household.data === undefined) {
    return (
      <p role="status" className="text-body text-text-muted">
        {t("loading")}
      </p>
    );
  }
  if (household.data.settings.recipeImport && !refused) {
    return (
      <RecipeImport
        onDisabled={() => {
          setRefused(true);
        }}
      />
    );
  }
  return (
    <RecipeEditor
      id={undefined}
      notice={<ImportOffNotice isAdmin={me.data?.member?.role === "admin"} />}
    />
  );
}

/**
 * The page: the form, and what each answer leads to.
 *
 * Side effects: Get recipe imports the link (POST /recipes/import-url), then opens the recipe in its editor, the
 * recipe already in the box, or the editor with what a page without recipe data had (through `lib/recipe-prefill.ts`, as the phone app's share page does). When the
 * server says import is off (an admin turned it off meanwhile), `onDisabled` runs.
 */
export function RecipeImport({ onDisabled }: { readonly onDisabled: () => void }) {
  const t = useTranslations("app.recipes.import");
  useDocumentTitle(t("title"));
  const offline = useOffline();
  const importRecipe = useImportRecipe();
  const [link, setLink] = useState("");
  const [failure, setFailure] = useState<ImportFailure | null>(null);
  const manual = () => {
    navigate(screenPath("app", "meals", "recipes", "new", "manual"));
  };

  const follow = (result: RecipeImportResult) => {
    // Each answer replaces this page's entry, so Back goes to the box rather than an empty link field.
    if (result.status === "imported") {
      reportEvent(linkImportEvent(result.recipe.sourceUrl));
      const notes = new URLSearchParams({ imported: "1" });
      if (result.servingsGuessed) notes.set("guessed", "servings");
      if (result.photo === "failed") notes.set("photo", "failed");
      navigate(`${screenPath("app", "meals", "recipes", result.recipe.id, "edit")}?${notes}`, {
        replace: true,
      });
    } else if (result.status === "exists") {
      toast(t("exists", { title: result.recipe.title }));
      navigate(screenPath("app", "meals", "recipes", result.recipe.id), { replace: true });
    } else {
      putRecipePrefill(result);
      navigate(RECIPE_PREFILL_PATH, { replace: true });
    }
  };

  const run = async (url: string) => {
    if (url.trim() === "" || importRecipe.isPending) return;
    setFailure(null);
    try {
      follow(await importRecipe.mutateAsync({ url: url.trim() }));
    } catch (error) {
      const code = error instanceof ApiError ? error.problem.code : undefined;
      const known = RECIPE_IMPORT_ERROR_CODES.find((candidate) => candidate === code);
      if (known === "import_disabled") onDisabled();
      else setFailure(known ?? "unavailable");
    }
  };

  return (
    <section aria-labelledby="recipe-import-title" className="flex max-w-2xl flex-col gap-5">
      <h1 id="recipe-import-title" className="text-title">
        {t("title")}
      </h1>
      <RecipeLinkForm
        link={link}
        onLinkChange={setLink}
        onImport={(url) => {
          void run(url);
        }}
        pending={importRecipe.isPending}
        failure={failure}
        offline={offline}
        onManual={manual}
      />
    </section>
  );
}
