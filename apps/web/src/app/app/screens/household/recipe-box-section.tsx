// recipe-box-section.tsx: Settings → Household → Import a recipe box: find a Mealie or Tandoor box's recipes, choose
// some or all, import them, and follow each import as the worker runs it.
"use client";

import {
  ApiError,
  RECIPE_BOX_SERVICES,
  type BoxRecipeChoice,
  type RecipeBoxService,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { BoxImportProgress } from "@/components/recipe-box/box-import-progress";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useRecipeBoxImports } from "@/lib/queries";
import { reportEvent } from "@/lib/reports";
import { useListBoxRecipes, useStartBoxImport } from "./recipe-box-writes";
import { DemoOff } from "../demo-off";

/** The failures the section can show in words, by the problem's code; anything else is `failed`. */
const KNOWN_FAILURES = [
  "box_unreachable",
  "box_unauthorized",
  "box_not_found",
  "box_bad_response",
  "validation",
] as const;

type Failure = (typeof KNOWN_FAILURES)[number] | "failed";

/**
 * Why a write failed, in the words the section has for it.
 *
 * @param error - What the write threw.
 * @returns The failure.
 */
function failureOf(error: unknown): Failure {
  const code = error instanceof ApiError ? error.problem.code : undefined;
  return KNOWN_FAILURES.find((known) => known === code) ?? "failed";
}

/**
 * The section (MEAL-3), for admins: its own form beside the household's. The token is a password field, never kept by
 * the screen once an import starts; the box's recipes are listed with every one chosen, to leave some out.
 *
 * @returns The section.
 */
export function RecipeBoxSection() {
  const t = useTranslations("app.household.recipeBox");
  const headingId = useId();
  const imports = useRecipeBoxImports(true);
  const list = useListBoxRecipes();
  const start = useStartBoxImport();
  const [service, setService] = useState<RecipeBoxService>("mealie");
  const [address, setAddress] = useState("");
  const [token, setToken] = useState("");
  const [recipes, setRecipes] = useState<readonly BoxRecipeChoice[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [failure, setFailure] = useState<Failure | null>(null);
  const connection = { service, address: address.trim(), token: token.trim() };
  const changed = (apply: () => void) => {
    apply();
    setRecipes(null);
    setFailure(null);
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <section aria-labelledby={headingId} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id={headingId} className="text-body font-semibold">
              {t("title")}
            </h2>
            <DemoOff />
            <p className="text-caption text-text-muted">{t("description")}</p>
          </div>
          <form
            className="flex flex-col gap-3"
            aria-label={t("title")}
            onSubmit={(event) => {
              event.preventDefault();
              setFailure(null);
              if (recipes === null) {
                list
                  .mutateAsync(connection)
                  .then(({ recipes: found }) => {
                    setRecipes(found);
                    setChosen(new Set(found.map((recipe) => recipe.id)));
                  })
                  .catch((error: unknown) => {
                    setFailure(failureOf(error));
                  });
                return;
              }
              // Every recipe chosen is the whole box: the worker reads its list again, so newer ones come too.
              const all = chosen.size === recipes.length;
              start
                .mutateAsync({ ...connection, recipeIds: all ? null : [...chosen] })
                .then(() => {
                  reportEvent({ name: "recipe.imported", fields: { source: "recipe-box" } });
                  setToken("");
                  setRecipes(null);
                })
                .catch((error: unknown) => {
                  setFailure(failureOf(error));
                });
            }}
          >
            <SelectField
              label={t("service")}
              value={service}
              onValueChange={(value) => {
                changed(() => {
                  setService(value);
                });
              }}
              options={RECIPE_BOX_SERVICES.map((value) => ({
                value,
                label: t(`services.${value}`),
              }))}
            />
            <TextField
              label={t("address")}
              description={t(`addressHints.${service}`)}
              value={address}
              inputMode="url"
              autoComplete="off"
              onChange={(event) => {
                changed(() => {
                  setAddress(event.target.value);
                });
              }}
            />
            <TextField
              label={t("token")}
              description={t(`tokenHints.${service}`)}
              type="password"
              value={token}
              autoComplete="off"
              onChange={(event) => {
                changed(() => {
                  setToken(event.target.value);
                });
              }}
            />
            {recipes !== null &&
              (recipes.length === 0 ? (
                <p className="text-body text-text-muted">{t("empty")}</p>
              ) : (
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-body font-semibold">
                    {t("found", { count: recipes.length })}
                  </legend>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setChosen(new Set(recipes.map((recipe) => recipe.id)));
                      }}
                    >
                      {t("all")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setChosen(new Set());
                      }}
                    >
                      {t("none")}
                    </Button>
                  </div>
                  <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
                    {recipes.map((recipe) => (
                      <li key={recipe.id}>
                        <label className="flex min-h-8 items-center gap-3 text-body">
                          <input
                            type="checkbox"
                            className="size-4 accent-brand"
                            checked={chosen.has(recipe.id)}
                            onChange={(event) => {
                              const next = new Set(chosen);
                              if (event.target.checked) next.add(recipe.id);
                              else next.delete(recipe.id);
                              setChosen(next);
                            }}
                          />
                          {recipe.title}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              ))}
            {failure !== null && (
              <p role="alert" className="text-body text-member-coral-ink">
                {t(`failures.${failure}`)}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {recipes === null ? (
                <Button
                  type="submit"
                  pending={list.isPending}
                  disabled={connection.address === "" || connection.token === ""}
                >
                  {list.isPending ? t("finding") : t("find")}
                </Button>
              ) : (
                <Button type="submit" pending={start.isPending} disabled={chosen.size === 0}>
                  {t("import", { count: chosen.size })}
                </Button>
              )}
            </div>
          </form>
          {imports.data !== undefined && imports.data.length > 0 && (
            <ul aria-label={t("imports")} className="flex flex-col divide-y">
              {imports.data.map((entry) => {
                const host = URL.canParse(entry.address)
                  ? new URL(entry.address).host
                  : entry.address;
                const read = entry.imported + entry.skipped + entry.failed;
                const status =
                  entry.errorCode !== null
                    ? t(`failures.${entry.errorCode}`)
                    : entry.status === "queued" || (entry.status === "running" && entry.total === 0)
                      ? t("waiting")
                      : t(entry.status === "done" ? "finished" : "progress", {
                          read,
                          total: entry.total,
                          imported: entry.imported,
                          skipped: entry.skipped,
                          failed: entry.failed,
                        });
                return (
                  <BoxImportProgress
                    key={entry.id}
                    title={t("from", { service: t(`services.${entry.service}`), host })}
                    status={status}
                    read={read}
                    total={entry.status === "running" ? entry.total : 0}
                    failing={entry.errorCode !== null}
                  />
                );
              })}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
