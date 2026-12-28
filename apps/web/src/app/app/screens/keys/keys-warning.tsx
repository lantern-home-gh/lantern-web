// keys-warning.tsx: the admin's notice in the top bar while the push or link key can't be read with the server's
// APP_SECRET_KEY, as after a restore with another .env, and the reset for an admin who can't put the old key back.
"use client";

import { apiFetch, keyHealthSchema, keysNeedAttention, type KeyHealth } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { StorageNotice } from "@/components/storage-usage";
import { useApiMutation } from "@/lib/api-mutation";
import { useKeyHealth } from "@/lib/queries";
import { ConfirmDialog } from "../family/dialogs";

/**
 * Which pairs wait, as the words choose between them.
 *
 * @param health - Each pair's state.
 * @returns `push`, `links`, or `both`.
 */
function waiting(health: KeyHealth): "push" | "links" | "both" {
  if (health.push === "unreadable" && health.links === "unreadable") return "both";
  return health.push === "unreadable" ? "push" : "links";
}

/**
 * Nothing until a pair can't be read; then a notice that opens what to do, with Reset for an admin who doesn't have
 * the old key. Nothing replaces a pair by itself, so putting the old key back and restarting clears the notice (#1942).
 *
 * @param props - Whether the signed-in member is an admin; no one else asks.
 * @param props.isAdmin - True for an admin.
 * @returns The notice, or nothing.
 * Network calls: GET /api/v1/settings/keys; on Reset, POST /api/v1/settings/keys/reset.
 */
export function KeysWarning({ isAdmin }: { readonly isAdmin: boolean }) {
  const t = useTranslations("app.keys");
  const health = useKeyHealth(isAdmin);
  const [open, setOpen] = useState(false);
  const reset = useApiMutation(
    (_: Record<string, never>, headers): Promise<KeyHealth> =>
      apiFetch(keyHealthSchema, "/settings/keys/reset", { method: "POST", headers }),
    ["household", "link"],
  );
  if (health.data === undefined || !keysNeedAttention(health.data)) return null;
  const which = waiting(health.data);
  return (
    <>
      <StorageNotice
        text={t("notice", { which })}
        onOpen={() => {
          setOpen(true);
        }}
      />
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("title", { which })}
        description={t("description", { which })}
        confirmLabel={t("reset", { which })}
        onConfirm={async () => {
          await reset.mutateAsync({});
        }}
      />
    </>
  );
}
