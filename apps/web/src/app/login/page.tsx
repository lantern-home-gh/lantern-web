// page.tsx: /login, email and password sign-in, in the brand's look (docs/decisions/337-brand.md): Lantern's mark over
// its glow, then a card with the form, or with who is signed in and a way to sign out.

// A Server Component, online-only: it reads the session to choose.

import { getAuth } from "@app/core";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { LanternMark } from "@/components/lantern-mark";
import { LoginForm } from "./login-form";
import { SignedIn } from "./signed-in";

// Evaluated on every request: the page depends on the session cookie.
export const dynamic = "force-dynamic";

/**
 * The sign-in page, or the signed-in state when the request carries a session.
 *
 * @param props - The page's address.
 * @param props.searchParams - `unsaved=1` when the app left a session the server had ended while changes made in it
 *   still waited, which were then thrown away with its offline cache (#920).
 */
export default async function LoginPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("login");
  const { unsaved } = await searchParams;
  const session = await getAuth().api.getSession({ headers: await headers() });
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center gap-7 overflow-hidden bg-background px-4 py-12">
      {/* The lantern's light, behind the mark: a soft circle of the brand's glow, not a wash over the page. */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-[18%] left-1/2 size-[560px] max-w-[120vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,var(--lantern-glow)_0%,transparent_65%)]"
      />
      <div className="relative flex flex-col items-center gap-3">
        <LanternMark size={72} />
        <span className="text-wordmark">{t("product")}</span>
      </div>
      <div className="relative w-full max-w-100 rounded-3xl border border-border bg-surface p-8 shadow-lg">
        <h1 className="text-date">{t("title")}</h1>
        {session === null ? (
          <>
            <p className="mt-1.5 mb-6 text-body text-text-muted">{t("lead")}</p>
            {unsaved === "1" && (
              <p role="status" className="mb-6 rounded-card bg-surface-muted p-3 text-body">
                {t("unsaved")}
              </p>
            )}
            <LoginForm />
            <p className="mt-5 text-body text-text-muted">{t("forgot")}</p>
          </>
        ) : (
          <div className="mt-6">
            <SignedIn name={session.user.name} />
          </div>
        )}
      </div>
      <p className="relative text-caption text-text-muted">{t("footer")}</p>
    </main>
  );
}
