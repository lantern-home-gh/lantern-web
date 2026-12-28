// signed-in.tsx: what /login shows to someone who already has a session: their name, a link into the app, and sign-out.
"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/app/app/screens/family/dialogs";
import { endSession } from "@/app/app/sign-out";
import { countPersistedWrites } from "@/lib/offline-cache";

/**
 * The signed-in state of /login. Signing out here does what the app's does (#1352): notifications off on this browser,
 * and a question first while changes still wait to be sent, since they go with the offline cache.
 *
 * @param props - Who is signed in.
 * @param props.name - Their name.
 * @returns The name, Continue, and Sign out.
 */
export function SignedIn({ name }: { readonly name: string }) {
  const t = useTranslations("login");
  const asks = useTranslations("app.signOut");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [waiting, setWaiting] = useState(0);

  async function signOut() {
    setPending(true);
    await endSession();
    // The cookie is cleared; the server part of the page now renders the form.
    router.refresh();
  }

  async function askFirst() {
    const count = await countPersistedWrites();
    if (count > 0) setWaiting(count);
    else await signOut();
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-body">{t("signedInAs", { name })}</p>
      <Link href="/app" className={buttonVariants()}>
        {t("continue")}
      </Link>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          void askFirst();
        }}
      >
        {t("signOut")}
      </Button>
      <ConfirmDialog
        open={waiting > 0}
        onOpenChange={(open) => {
          if (!open) setWaiting(0);
        }}
        title={asks("title")}
        description={asks("description", { count: waiting })}
        confirmLabel={asks("confirm")}
        onConfirm={signOut}
      />
    </div>
  );
}
