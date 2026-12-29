// aisle-dialog.tsx: moving a grocery item to another category ("aisle" in the code). It moves the item's product, so
// the dialog says every item of it and the next one go there too (docs/decisions/418-items-products.md). Online only.
"use client";

import { AISLES, itemName, type ListItem } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  type ResponsiveDialogProps,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { useSetItemAisle } from "@/lib/offline-writes-lists";

/**
 * The aisle dialog, open while an item is given.
 *
 * Side effects: `PATCH`es the item's category, which moves its product (LST-10): every item of it, on every list, and
 * the next one added go there too.
 *
 * @param props - The item, how to close, and where the focus goes then.
 * @param props.item - The item to move, or null while closed.
 * @param props.onClose - Called once the item has moved, or the dialog is dismissed.
 * @param props.finalFocus - Where the focus goes as it closes: the item's row has moved by then, to its new category,
 *   so the control that opened the dialog has left the page (#1394).
 */
export function AisleDialog({
  item,
  onClose,
  finalFocus,
}: {
  readonly item: ListItem | null;
  readonly onClose: () => void;
  readonly finalFocus?: ResponsiveDialogProps["finalFocus"];
}) {
  const t = useTranslations("app.lists.aisle");
  const aisles = useTranslations("lists.aisles");
  const setAisle = useSetItemAisle();
  const [failed, setFailed] = useState(false);
  const current = item?.category ?? "other";
  return (
    <ResponsiveDialog
      open={item !== null}
      finalFocus={finalFocus}
      onOpenChange={(open) => {
        if (open) return;
        setFailed(false);
        onClose();
      }}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>
          {t("title", { text: item === null ? "" : itemName(item) })}
        </ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {t("always", { text: item === null ? "" : itemName(item) })}
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-3">
        <div role="group" aria-label={t("aisles")} className="grid grid-cols-2 gap-2">
          {AISLES.map((aisle) => (
            <Button
              key={aisle}
              variant={aisle === current ? "default" : "outline"}
              aria-pressed={aisle === current}
              pending={setAisle.isPending && setAisle.variables.category === aisle}
              disabled={setAisle.isPending}
              className="justify-start"
              onClick={() => {
                if (item === null) return;
                setFailed(false);
                setAisle
                  .mutateAsync({ item, category: aisle })
                  .then(onClose)
                  .catch(() => {
                    setFailed(true);
                  });
              }}
            >
              {aisles(aisle)}
            </Button>
          ))}
        </div>
        {failed && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("failed")}
          </p>
        )}
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
