// reset-demo.tsx: Settings → "Reset to demo", shown to admins outside production: it queues the reset and signs the
// person out, since the reset ends every session; the new admin password is in the worker log.
"use client";

import { apiFetch, resetDemoResponseSchema } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { useApiMutation } from "@/lib/api-mutation";
import { ConfirmDialog } from "./family/dialogs";

/** The section with its button and confirmation. */
export function ResetDemo() {
  const t = useTranslations("app.settings.resetDemo");
  const [open, setOpen] = useState(false);
  const reset = useApiMutation(
    (_input: Record<string, never>, headers) =>
      apiFetch(resetDemoResponseSchema, "/admin/reset-demo", { method: "POST", headers }),
    [],
  );
  return (
    <SettingsSection title={t("title")} description={t("description")}>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t("button")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("confirmTitle")}
        description={t("confirmDescription")}
        confirmLabel={t("confirm")}
        onConfirm={async () => {
          await reset.mutateAsync({});
          // The worker ends every session as it empties the database; a full navigation leaves nothing cached.
          window.location.assign("/login");
        }}
      />
    </SettingsSection>
  );
}
