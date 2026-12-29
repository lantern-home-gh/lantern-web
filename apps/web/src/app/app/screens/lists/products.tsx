// products.tsx: the household's products at /app/lists/products: everything its grocery lists and recipes name, by
// category and searchable, with when each was last bought and used.

// Each filed under another category, given the store it's always bought at while the household has stores, renamed,
// merged into another, or deleted. Adults and admins only, and online only. The pairs Lantern found close (LST-11, with
// the AI's help while it's on) come first, under Possibly the same, and Find duplicates looks over every product.
"use client";

import { AISLES, ApiError, type Aisle, type Product } from "@app/shared";
import { EllipsisVerticalIcon, MergeIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingRows } from "@/components/loading-skeletons";
import { DuplicatePairs } from "@/components/lists/duplicate-pairs";
import { SplitNames } from "@/components/lists/split-names";
import { StoreSelect } from "@/components/lists/store-select";
import { SelectField } from "@/components/select-field";
import { LIST_CARD } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDuplicatePairs, useProductSplits, useProducts, useStores } from "@/lib/queries";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import { useProductDates } from "./product-dates";
import {
  useDecidePair,
  useDecideSplit,
  useDeleteProduct,
  useFindDuplicates,
  useMergeProduct,
  useUpdateProduct,
} from "./product-writes";
import { holderOf, otherNames, productGroups } from "./products-view";

/** The product a dialog is open for, and a key per opening, so its fields start afresh. */
interface Opened {
  readonly product: Product;
  readonly key: number;
}

/**
 * The Products page.
 *
 * Side effects: a category or store chosen is sent at once (PATCH /products/:id), and a store moves the product's
 * unchecked items with it (LST-9); Rename sends the new name, Merge the product kept (POST /products/:id/merge), and
 * Delete, after a confirmation, deletes the product (DELETE /products/:id). Keep merges a pair into the product chosen
 * (POST /products/duplicates/:id/merge), Not the same keeps it apart (.../not-same), and Find duplicates queues a look
 * over every product (POST /products/duplicates/find).
 *
 * @param props - Where Back goes.
 * @param props.backTo - The Lists screen's path.
 */
export function ProductsScreen({ backTo }: { readonly backTo: string }) {
  const t = useTranslations("app.lists.products");
  const aisleNames = useTranslations("lists.aisles");
  const locale = useLocale();
  const products = useProducts();
  // The household's stores (LST-9): with none, nothing is bought at one, so the rows don't offer it.
  const stores = useStores();
  const dates = useProductDates();
  const update = useUpdateProduct();
  const merge = useMergeProduct();
  const remove = useDeleteProduct();
  // LST-11: Lantern's own rules find pairs with or without AI.
  const pairs = useDuplicatePairs();
  const decide = useDecidePair();
  // LST-12: names the rules read as several things without being sure.
  const splits = useProductSplits();
  const decideSplit = useDecideSplit();
  const find = useFindDuplicates();
  const [looking, setLooking] = useState<"looking" | "tooMany" | "failed" | null>(null);
  const [search, setSearch] = useState("");
  const [failed, setFailed] = useState(false);
  const [renaming, setRenaming] = useState<Opened | null>(null);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  // The product a refused name belongs to, which the rename offers to merge into instead.
  const [taken, setTaken] = useState<Product | null>(null);
  const [merging, setMerging] = useState<Opened | null>(null);
  const [into, setInto] = useState("");
  // The product being deleted outlives its dialog's open state, so the closing dialog keeps its words.
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const all = products.data ?? [];
  const groups = productGroups(all, search, locale);
  const categories = AISLES.map((value) => ({ value, label: aisleNames(value) }));
  const othersThan = (product: Product) =>
    all
      .filter((other) => other.id !== product.id)
      .sort((a, b) => a.name.localeCompare(b.name, locale));
  const openMerge = (product: Product, target?: string) => {
    setInto(target ?? othersThan(product)[0]?.id ?? "");
    setMerging((current) => ({ product, key: (current?.key ?? 0) + 1 }));
  };

  const change = (product: Product, body: { category: Aisle } | { storeId: string | null }) => {
    setFailed(false);
    update.mutateAsync({ id: product.id, body }).catch(() => {
      setFailed(true);
    });
  };
  const storeList = stores.data ?? [];

  const row = (product: Product) => {
    const also = otherNames(product);
    const categorySelect = (
      <SelectField
        hideLabel
        label={t("categoryFor", { name: product.name })}
        value={product.category ?? "other"}
        disabled={update.isPending}
        onValueChange={(category) => {
          change(product, { category });
        }}
        options={categories}
      />
    );
    return (
      <li key={product.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold">{product.name}</span>
          <span className="truncate text-caption text-text-muted">{dates(product)}</span>
          {also.length > 0 && (
            <span className="truncate text-caption text-text-muted">
              {t("alsoCalled", { names: also.join(", ") })}
            </span>
          )}
        </div>
        {storeList.length === 0 ? (
          <div className="w-48 shrink-0">{categorySelect}</div>
        ) : (
          // Both selects take a line of their own on a phone, under the name and its menu.
          <div className="order-last flex w-full gap-2 sm:order-none sm:w-auto">
            <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">{categorySelect}</div>
            <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
              <StoreSelect
                hideLabel
                label={t("storeFor", { name: product.name })}
                anyLabel={t("anyStore")}
                stores={storeList}
                value={product.storeId ?? null}
                disabled={update.isPending}
                onChange={(storeId) => {
                  change(product, { storeId });
                }}
              />
            </div>
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("menu", { name: product.name })}
                className="text-text-muted"
              />
            }
          >
            <EllipsisVerticalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() => {
                  setName(product.name);
                  setNameError(undefined);
                  setTaken(null);
                  setRenaming((current) => ({ product, key: (current?.key ?? 0) + 1 }));
                }}
              >
                <PencilIcon />
                {t("rename")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={all.length < 2}
                onClick={() => {
                  openMerge(product);
                }}
              >
                <MergeIcon />
                {t("merge")}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  setDeleting(product);
                  setDeleteOpen(true);
                }}
              >
                <Trash2Icon />
                {t("delete")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    );
  };

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={backTo} backLabel={t("back")} />
      <p className="text-body text-text-muted">{t("description")}</p>
      <div className="flex flex-col gap-1">
        <Button
          variant="outline"
          className="self-start"
          pending={find.isPending}
          disabled={looking === "looking"}
          onClick={() => {
            find.mutateAsync({}).then(
              () => {
                setLooking("looking");
              },
              (error: unknown) => {
                setLooking(
                  error instanceof ApiError && error.problem.code === "too_many_checks"
                    ? "tooMany"
                    : "failed",
                );
              },
            );
          }}
        >
          {find.isPending ? t("duplicates.finding") : t("duplicates.find")}
        </Button>
        {looking !== null && (
          <p role="status" className="text-body text-text-muted">
            {t(`duplicates.${looking}`)}
          </p>
        )}
      </div>
      <SplitNames
        splits={splits.data ?? []}
        categoryName={(category) => aisleNames(category)}
        busy={decideSplit.isPending}
        onSplit={(split) => {
          setFailed(false);
          decideSplit.mutateAsync({ id: split.id, decision: "split" }).catch(() => {
            setFailed(true);
          });
        }}
        onKeep={(split) => {
          setFailed(false);
          decideSplit.mutateAsync({ id: split.id, decision: "keep" }).catch(() => {
            setFailed(true);
          });
        }}
      />
      <DuplicatePairs
        pairs={pairs.data ?? []}
        categoryName={(category) => aisleNames(category)}
        busy={decide.isPending}
        onKeep={(pair, kept) => {
          setFailed(false);
          decide.mutateAsync({ id: pair.id, into: kept }).catch(() => {
            setFailed(true);
          });
        }}
        onNotSame={(pair) => {
          setFailed(false);
          decide.mutateAsync({ id: pair.id, into: null }).catch(() => {
            setFailed(true);
          });
        }}
      />
      {failed && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t("failed")}
        </p>
      )}
      <TextField
        label={t("search")}
        type="search"
        value={search}
        autoComplete="off"
        onChange={(event) => {
          setSearch(event.target.value);
        }}
      />
      {products.data === undefined ? (
        products.isPending ? (
          <LoadingRows label={t("loading")} rows={8} />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : all.length === 0 ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : groups.length === 0 ? (
        <p className="text-body text-text-muted">{t("noMatch")}</p>
      ) : (
        groups.map((group) => (
          <section
            key={group.category}
            aria-labelledby={`products-${group.category}`}
            className="flex flex-col gap-2"
          >
            <h2
              id={`products-${group.category}`}
              className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
            >
              {aisleNames(group.category)}
            </h2>
            <ul className={LIST_CARD}>{group.products.map(row)}</ul>
          </section>
        ))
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
            description={t("renameDescription", { name: renaming.product.name })}
            submitLabel={t("renameSubmit")}
            validate={() => {
              // A name another product has is refused (409), so it is caught here, with a merge offered instead.
              const holder = holderOf(all, name, renaming.product.id);
              setTaken(holder ?? null);
              const error =
                name.trim() === ""
                  ? t("nameRequired")
                  : holder === undefined
                    ? undefined
                    : t("nameTaken", { holder: holder.name });
              setNameError(error);
              return error === undefined;
            }}
            onSubmit={async () => {
              await update.mutateAsync({ id: renaming.product.id, body: { name: name.trim() } });
            }}
          >
            <TextField
              label={t("name")}
              value={name}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
              error={nameError}
            />
            {taken !== null && (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={() => {
                  const { product } = renaming;
                  setRenaming(null);
                  openMerge(product, taken.id);
                }}
              >
                <MergeIcon data-icon="inline-start" />
                {t("mergeInstead", { name: taken.name })}
              </Button>
            )}
          </FormDialog>
        )}
      </DialogPresence>
      <DialogPresence>
        {merging !== null && (
          <FormDialog
            key={merging.key}
            open
            onOpenChange={(open) => {
              if (!open) setMerging(null);
            }}
            title={t("mergeTitle", { name: merging.product.name })}
            description={t("mergeDescription", { name: merging.product.name })}
            submitLabel={t("mergeSubmit")}
            validate={() => into !== ""}
            onSubmit={async () => {
              await merge.mutateAsync({ id: merging.product.id, into });
            }}
          >
            <SelectField
              label={t("mergeInto")}
              value={into}
              onValueChange={setInto}
              options={othersThan(merging.product).map((other) => ({
                value: other.id,
                label: other.name,
              }))}
            />
          </FormDialog>
        )}
      </DialogPresence>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("deleteTitle", { name: deleting?.name ?? "" })}
        description={t("deleteDescription")}
        confirmLabel={t("delete")}
        onConfirm={async () => {
          if (deleting !== null) await remove.mutateAsync({ id: deleting.id });
        }}
      />
    </section>
  );
}
