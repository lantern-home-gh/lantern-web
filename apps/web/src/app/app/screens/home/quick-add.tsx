// quick-add.tsx: Home's quick add: the floating button that, on Home, offers a choice of what to add (SPEC Section 8.3),
// each choice opening its own screen's editor there, with that screen's rules for a PIN.
"use client";

import type { MemberRole } from "@app/shared";
import {
  CalendarPlusIcon,
  GiftIcon,
  ClipboardCheckIcon,
  PlusIcon,
  ShoppingBasketIcon,
  SparklesIcon,
  SquareCheckBigIcon,
  UtensilsIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { FloatingActionButton } from "@/components/floating-action-button";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { addPath } from "@/lib/add-request";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useListBoardView } from "@/lib/offline-lists";

/** What Home's quick add can start. */
export type QuickAddKind = "event" | "item" | "todo" | "meal" | "chore" | "reward" | "import";

/**
 * What a surface offers. A display offers everything, each screen asking for a PIN where it must; in the app, what the
 * member's role may add (MEM-1): events, meals, chores, and rewards for adults and admins, list items and to-dos for
 * children too, and nothing for the contributor. Rewards only while points are on (RWD-8).
 *
 * @param surface - The app or a display.
 * @param role - The signed-in member's role; none on a display.
 * @param pointsOn - Whether the household has points and rewards switched on.
 * @param aiOn - Whether AI is on, which adds Import with AI in the app.
 * @returns The kinds, in the chooser's order.
 */
export function quickAddKinds(
  surface: Surface,
  role: MemberRole | null | undefined,
  pointsOn = true,
  aiOn = false,
): QuickAddKind[] {
  if (surface === "display" || role === "admin" || role === "adult") {
    return [
      "event",
      "item",
      "todo",
      "meal",
      "chore",
      ...(pointsOn ? (["reward"] as const) : []),
      // Import with AI is the app's alone, and only while AI is on (AI-1).
      ...(aiOn && surface === "app" ? (["import"] as const) : []),
    ];
  }
  return role === "child" ? ["item", "todo"] : [];
}

/**
 * The button and its chooser. In the app the button is for phones and tablets, below lg, as the calendar's is; the
 * phone's bottom bar holds tabs only (#1654).
 *
 * @param props - Where, and what it offers.
 * @param props.surface - The app or a display.
 * @param props.kinds - What it offers, from {@link quickAddKinds}; never empty.
 */
export function QuickAdd({
  surface,
  kinds,
}: {
  readonly surface: Surface;
  readonly kinds: readonly QuickAddKind[];
}) {
  const t = useTranslations("app.home.quickAdd");
  const [open, setOpen] = useState(false);
  return (
    <>
      <FloatingActionButton
        label={t("label")}
        // The display's sits above its bottom tab bar when it stands in portrait.
        className={surface === "display" ? "portrait:bottom-18" : "lg:hidden"}
        onClick={() => {
          setOpen(true);
        }}
      >
        <PlusIcon />
      </FloatingActionButton>
      <QuickAddChooser surface={surface} kinds={kinds} open={open} onOpenChange={setOpen} />
    </>
  );
}

/**
 * The choice of what to add. A choice goes to its screen with `?add=1`, where the screen opens its own editor; a list
 * item goes to the household's Grocery list.
 *
 * @param props - Where, what it offers, and whether it's open.
 * @param props.surface - The app or a display.
 * @param props.kinds - What it offers, from {@link quickAddKinds}.
 * @param props.open - Whether the chooser is open.
 * @param props.onOpenChange - Called to open or close it.
 * Side effect: a choice navigates to its screen.
 */
export function QuickAddChooser({
  surface,
  kinds,
  open,
  onOpenChange,
}: {
  readonly surface: Surface;
  readonly kinds: readonly QuickAddKind[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("app.home.quickAdd");
  const { lists } = useListBoardView();
  const grocery = lists?.find((list) => list.isDefaultGrocery);
  const targets: Readonly<Record<QuickAddKind, { icon: ReactNode; path: string }>> = {
    event: { icon: <CalendarPlusIcon />, path: screenPath(surface, "calendar") },
    chore: { icon: <ClipboardCheckIcon />, path: screenPath(surface, "chores") },
    item: {
      icon: <ShoppingBasketIcon />,
      path:
        grocery === undefined
          ? screenPath(surface, "lists")
          : screenPath(surface, "lists", grocery.id),
    },
    todo: { icon: <SquareCheckBigIcon />, path: screenPath(surface, "todos") },
    meal: { icon: <UtensilsIcon />, path: screenPath(surface, "meals") },
    reward: { icon: <GiftIcon />, path: screenPath(surface, "chores", "rewards") },
    // The app's own tab, which the shared screens' paths don't name.
    import: { icon: <SparklesIcon />, path: "/app/imports" },
  };
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} className="sm:max-w-sm">
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">{t("title")}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody>
        <div className="grid grid-cols-2 gap-2">
          {kinds.map((kind) => (
            <Button
              key={kind}
              variant="outline"
              className="h-auto flex-col gap-2 py-4 [&_svg]:size-6"
              onClick={() => {
                onOpenChange(false);
                navigate(addPath(targets[kind].path));
              }}
            >
              {targets[kind].icon}
              {t(kind)}
            </Button>
          ))}
        </div>
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
