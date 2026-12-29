// stores.tsx: the household's stores at /app/lists/stores: each with its layout, its categories in the order the store
// is walked and an aisle label for each; stores added, renamed, laid out, and deleted.

// Adults and admins only, and online only.
"use client";

import type { Store, StoreAisle } from "@app/shared";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingRows } from "@/components/loading-skeletons";
import { FocusableButton } from "@/components/focusable-button";
import { IconButton } from "@/components/icon-button";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useStores } from "@/lib/queries";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import { useCreateStore, useDeleteStore, useUpdateStore } from "./store-writes";
import { moveCategory, sameLayout, storeNameProblem, type StoreNameProblem } from "./stores-view";

interface StoreCardProps {
  readonly store: Store;
  readonly onRename: () => void;
  readonly onDelete: () => void;
}

/**
 * One store: its name and menu, and its layout as edited, saved as a whole. The draft starts again from what the server
 * holds whenever the saved layout changes. The move buttons, Undo changes, and Save layout stay focusable while
 * unavailable, at either end or with nothing to save, so the one pressed keeps the focus, as a move button does while
 * its row moves.
 *
 * Side effects: Save sends the layout (PATCH /stores/:id).
 *
 * @param props - The store, and what its menu does.
 * @param props.store - The store as saved.
 * @param props.onRename - Opens the rename dialog.
 * @param props.onDelete - Opens the delete confirmation.
 */
function StoreCard({ store, onRename, onDelete }: StoreCardProps) {
  const t = useTranslations("app.lists.stores");
  const aisleNames = useTranslations("lists.aisles");
  const update = useUpdateStore();
  const [draft, setDraft] = useState<StoreAisle[]>(store.layout);
  const [failed, setFailed] = useState(false);
  // A saved layout that changes (this card's Save, or another device's) starts the draft again, set during render, as
  // React suggests for state that follows a prop. The card isn't remounted for it, as it once was, since a remount
  // would drop the focus from the Save just pressed.
  const [base, setBase] = useState(store.layout);
  if (!sameLayout(base, store.layout)) {
    setBase(store.layout);
    setDraft(store.layout);
    setFailed(false);
  }
  // React moves a row down by taking it out of the page and putting it back after the row it passes, which drops the
  // focus from the move button just pressed: that button takes it back once its row has moved, unless something else
  // has it by then.
  const movedRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const pressed = movedRef.current;
    movedRef.current = null;
    if (!pressed?.isConnected) return;
    const active = pressed.ownerDocument.activeElement;
    if (active === null || active === pressed.ownerDocument.body) pressed.focus();
  });
  const move = (index: number, by: -1 | 1, pressed: HTMLElement) => {
    movedRef.current = pressed;
    setDraft(moveCategory(draft, index, by));
  };
  const changed = !sameLayout(draft, store.layout);
  const save = () => {
    setFailed(false);
    const layout = draft.map((entry) => {
      const label = entry.aisleLabel?.trim() ?? "";
      return { category: entry.category, aisleLabel: label === "" ? null : label };
    });
    update.mutateAsync({ id: store.id, body: { layout } }).catch(() => {
      setFailed(true);
    });
  };
  return (
    <section aria-labelledby={`store-${store.id}`} className="rounded-card border bg-card">
      <div className="flex items-center gap-2 px-4 py-2">
        <h2 id={`store-${store.id}`} className="min-w-0 flex-1 truncate text-base font-extrabold">
          {store.name}
        </h2>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("menu", { name: store.name })}
                className="text-text-muted"
              />
            }
          >
            <EllipsisVerticalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={onRename}>
                <PencilIcon />
                {t("rename")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <Trash2Icon />
                {t("delete")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ol
        aria-label={t("layoutOf", { name: store.name })}
        className="divide-y divide-border border-t"
      >
        {draft.map((entry, index) => {
          const category = aisleNames(entry.category);
          return (
            <li key={entry.category} className="flex flex-wrap items-center gap-2 px-4 py-1.5">
              <span className="w-6 text-caption text-text-muted tabular-nums">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{category}</span>
              <Input
                aria-label={t("labelFor", { category })}
                placeholder={t("labelPlaceholder")}
                value={entry.aisleLabel ?? ""}
                maxLength={40}
                className="w-36"
                onChange={(event) => {
                  setDraft(
                    draft.map((other, at) =>
                      at === index ? { ...other, aisleLabel: event.target.value } : other,
                    ),
                  );
                }}
              />
              <IconButton
                size="sm"
                label={t("up", { category })}
                focusableWhenDisabled
                disabled={index === 0}
                onClick={(event) => {
                  move(index, -1, event.currentTarget);
                }}
              >
                <ArrowUpIcon />
              </IconButton>
              <IconButton
                size="sm"
                label={t("down", { category })}
                focusableWhenDisabled
                disabled={index === draft.length - 1}
                onClick={(event) => {
                  move(index, 1, event.currentTarget);
                }}
              >
                <ArrowDownIcon />
              </IconButton>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-2">
        {failed && (
          <p role="alert" className="mr-auto text-body text-member-coral-ink">
            {t("failed")}
          </p>
        )}
        <FocusableButton
          variant="ghost"
          disabled={!changed}
          onClick={() => {
            setDraft(store.layout);
          }}
        >
          {t("reset")}
        </FocusableButton>
        <FocusableButton pending={update.isPending} disabled={!changed} onClick={save}>
          {t("save")}
        </FocusableButton>
      </div>
    </section>
  );
}

/**
 * The Stores page. Adding or renaming a store checks its name first (`storeNameProblem`): a blank one, or one another
 * store has in any case, shows under the field and sends nothing.
 *
 * Side effects: Add sends a new store (POST /stores); Rename sends its name and a card's Save its layout (PATCH
 * /stores/:id); Delete, after a confirmation, deletes it (DELETE /stores/:id).
 *
 * @param props - Where Back goes.
 * @param props.backTo - The Lists screen's path.
 */
export function StoresScreen({ backTo }: { readonly backTo: string }) {
  const t = useTranslations("app.lists.stores");
  const stores = useStores();
  const create = useCreateStore();
  const update = useUpdateStore();
  const remove = useDeleteStore();
  const [name, setName] = useState("");
  const [nameProblem, setNameProblem] = useState<StoreNameProblem | null>(null);
  const [failed, setFailed] = useState(false);
  // The store being renamed, and a key per opening so the field starts from its name.
  const [renaming, setRenaming] = useState<{ store: Store; key: number } | null>(null);
  const [newName, setNewName] = useState("");
  const [renameProblem, setRenameProblem] = useState<StoreNameProblem | null>(null);
  // The store being deleted outlives its dialog's open state, so the closing dialog keeps its words.
  const [deleting, setDeleting] = useState<Store | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // A name field's error, in words.
  const nameWords = (problem: StoreNameProblem | null, typed: string) =>
    problem === null
      ? undefined
      : problem === "required"
        ? t("nameRequired")
        : t("nameTaken", { name: typed.trim() });

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={backTo} backLabel={t("back")} />
      <p className="text-body text-text-muted">{t("description")}</p>
      {failed && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t("failed")}
        </p>
      )}
      <form
        className="grid w-full gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = storeNameProblem(name, stores.data ?? []);
          setNameProblem(problem);
          if (problem !== null) return;
          setFailed(false);
          create
            .mutateAsync({ name: name.trim() })
            .then(() => {
              setName("");
            })
            .catch(() => {
              setFailed(true);
            });
        }}
      >
        <TextField
          label={t("name")}
          value={name}
          maxLength={100}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
            setNameProblem(null);
          }}
          error={nameWords(nameProblem, name)}
        />
        <Button type="submit" pending={create.isPending}>
          {t("add")}
        </Button>
      </form>
      {stores.data === undefined ? (
        stores.isPending ? (
          <LoadingRows label={t("loading")} rows={3} />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : stores.data.length === 0 ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        stores.data.map((store) => (
          <StoreCard
            key={store.id}
            store={store}
            onRename={() => {
              setNewName(store.name);
              setRenameProblem(null);
              setRenaming((current) => ({ store, key: (current?.key ?? 0) + 1 }));
            }}
            onDelete={() => {
              setDeleting(store);
              setDeleteOpen(true);
            }}
          />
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
            description={t("renameDescription", { name: renaming.store.name })}
            submitLabel={t("renameSubmit")}
            validate={() => {
              const problem = storeNameProblem(newName, stores.data ?? [], renaming.store.id);
              setRenameProblem(problem);
              return problem === null;
            }}
            onSubmit={async () => {
              await update.mutateAsync({ id: renaming.store.id, body: { name: newName.trim() } });
            }}
          >
            <TextField
              label={t("name")}
              value={newName}
              maxLength={100}
              autoComplete="off"
              onChange={(event) => {
                setNewName(event.target.value);
                setRenameProblem(null);
              }}
              error={nameWords(renameProblem, newName)}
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
