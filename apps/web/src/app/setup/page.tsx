// page.tsx: /setup, where a fresh installation starts, in the brand's look: Lantern's mark over its glow, then the
// wizard, or a redirect to the app once setup has run.

// A Server Component decides which, so the wizard never renders on a set-up instance.

import { getDb, getPlan, getSetupStatus, reportsStep, upgradeUrl } from "@app/core";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LanternMark } from "@/components/lantern-mark";
import { SetupWizard } from "./wizard";

// Evaluated on every request: whether setup has run changes at run time.
export const dynamic = "force-dynamic";

/**
 * The setup page, or a redirect to /app once setup has run.
 *
 * @returns The page.
 */
export default async function SetupPage() {
  const status = await getSetupStatus(getDb(), process.env);
  if (status.complete) redirect("/app");
  const t = await getTranslations("setup");
  return (
    <main className="relative flex min-h-dvh flex-col items-center gap-7 overflow-hidden bg-background px-4 pt-10 pb-14 sm:px-8">
      {/* The brand's glow behind the mark, as on /login (docs/decisions/337-brand.md). */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-10 left-1/2 size-[520px] max-w-[120vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,var(--lantern-glow)_0%,transparent_65%)]"
      />
      <header className="relative flex items-center gap-2.5">
        <LanternMark size={40} />
        <h1 className="text-date">{t("title")}</h1>
      </header>
      <SetupWizard
        tokenSource={status.tokenSource}
        hosted={getPlan() !== "self"}
        accountUrl={upgradeUrl()}
        reports={reportsStep()}
      />
    </main>
  );
}
