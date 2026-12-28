// recipe-form.tsx: the recipe editor's fields: the cover photo, title, link, servings and times, ingredients beside a
// preview of how they read, the method, tags, notes, and the favourite. It keeps no state of its own.
"use client";

import { parseIngredientLines, type RecipePhoto } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { IngredientList } from "@/components/meals/ingredient-list";
import { TextField } from "@/components/text-field";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ingredientLinesOf, type RecipeDraft, type RecipeProblems } from "./editor";
import { RecipePhotoField } from "./recipe-photo-field";

export interface RecipeFormProps {
  readonly draft: RecipeDraft;
  readonly onChange: (change: Partial<RecipeDraft>) => void;
  /** The problems to show: the editor passes them once Save has been pressed. */
  readonly problems: RecipeProblems;
  /** The cover photo shown now: the recipe's own, one uploaded in its place, or none. */
  readonly photo: RecipePhoto | null;
  /** Called with a photo uploaded, or null for Remove, which the recipe's save sends. */
  readonly onPhotoChange: (photo: RecipePhoto | null) => void;
  /** Holds the photo's buttons, while the recipe saves or the device is offline. */
  readonly photoDisabled?: boolean;
}

/** The fields, in the order a recipe is written down. */
export function RecipeForm({
  draft,
  onChange,
  problems,
  photo,
  onPhotoChange,
  photoDisabled = false,
}: RecipeFormProps) {
  const t = useTranslations("app.recipes.editor");
  const id = useId();
  const preview = parseIngredientLines(ingredientLinesOf(draft.ingredients));
  const problem = (field: keyof RecipeProblems) => {
    const found = problems[field];
    return found === undefined ? undefined : t(`problems.${field}`);
  };
  const time = (field: "prepMinutes" | "cookMinutes" | "totalMinutes") => (
    <TextField
      label={t(field)}
      value={draft[field]}
      inputMode="numeric"
      onChange={(event) => {
        onChange({ [field]: event.target.value });
      }}
      error={problem(field)}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <RecipePhotoField photo={photo} onChange={onPhotoChange} disabled={photoDisabled} />
      <TextField
        label={t("title")}
        value={draft.title}
        autoComplete="off"
        onChange={(event) => {
          onChange({ title: event.target.value });
        }}
        error={problem("title")}
      />
      <TextField
        label={t("sourceUrl")}
        type="url"
        value={draft.sourceUrl}
        placeholder="https://"
        onChange={(event) => {
          onChange({ sourceUrl: event.target.value });
        }}
        error={problem("sourceUrl")}
      />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <TextField
          label={t("servings")}
          value={draft.servings}
          inputMode="numeric"
          onChange={(event) => {
            onChange({ servings: event.target.value });
          }}
          error={problem("servings")}
        />
        {time("prepMinutes")}
        {time("cookMinutes")}
        {time("totalMinutes")}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-ingredients`}>{t("ingredients")}</FieldLabel>
          <Textarea
            id={`${id}-ingredients`}
            value={draft.ingredients}
            rows={10}
            aria-describedby={`${id}-ingredients-help`}
            onChange={(event) => {
              onChange({ ingredients: event.target.value });
            }}
          />
          <FieldDescription id={`${id}-ingredients-help`}>{t("ingredientsHelp")}</FieldDescription>
        </Field>
        <section aria-label={t("preview")} className="flex flex-col gap-2">
          {/* Under the editor's h1, so an h2 (#1393), and its sections' headings one below it. */}
          <h2 className="text-caption font-extrabold tracking-wide text-text-muted uppercase">
            {t("preview")}
          </h2>
          {preview.length === 0 ? (
            <p className="text-body text-text-muted">{t("previewEmpty")}</p>
          ) : (
            <IngredientList ingredients={preview} factor={1} sectionHeading="h3" />
          )}
        </section>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-steps`}>{t("steps")}</FieldLabel>
        <Textarea
          id={`${id}-steps`}
          value={draft.steps}
          rows={8}
          aria-describedby={`${id}-steps-help`}
          onChange={(event) => {
            onChange({ steps: event.target.value });
          }}
        />
        <FieldDescription id={`${id}-steps-help`}>{t("stepsHelp")}</FieldDescription>
      </Field>
      <TextField
        label={t("tags")}
        value={draft.tags}
        description={t("tagsHelp")}
        autoComplete="off"
        onChange={(event) => {
          onChange({ tags: event.target.value });
        }}
        error={problem("tags")}
      />
      <Field>
        <FieldLabel htmlFor={`${id}-notes`}>{t("notes")}</FieldLabel>
        <Textarea
          id={`${id}-notes`}
          value={draft.notes}
          maxLength={5000}
          onChange={(event) => {
            onChange({ notes: event.target.value });
          }}
        />
      </Field>
      {/* Base UI's switch keeps its own id, so a label's htmlFor can't reach it; it's named by the text instead. */}
      <div className="flex items-center gap-3">
        <Switch
          aria-labelledby={`${id}-favorite`}
          checked={draft.favorite}
          onCheckedChange={(favorite: boolean) => {
            onChange({ favorite });
          }}
        />
        <span id={`${id}-favorite`} className="text-body font-semibold">
          {t("favorite")}
        </span>
      </div>
    </div>
  );
}
