// layout.tsx: the root layout.

// The HTML document around every page, with the global styles, the design tokens, the theme script, the bundled font,
// the translations provider, the environment banner outside production, and the HTTPS notice.

import { designTokensCss } from "@app/shared";
import type { Metadata } from "next";
import { getAppEnv } from "@app/core";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BootLoader } from "@/components/boot-loader";
import { EnvironmentBanner } from "@/components/environment-banner";
import { InsecureContextNotice } from "@/components/insecure-context-notice";
import { resolveHouseholdLook } from "@/theme/household-theme";
import { ACCENT_ATTRIBUTE, HEMISPHERE_ATTRIBUTE, THEME_DEFAULT_ATTRIBUTE } from "@/theme/theme";
import { ThemeScript } from "@/theme/theme-script";
import { figtree } from "./fonts";
import "./globals.css";
import { PAGE_ICONS } from "./page-icons";

// The favicon and the touch icon, drawn per environment by the icon route (src/app/icons/[file]/route.tsx).
export const metadata: Metadata = {
  title: "Lantern",
  icons: PAGE_ICONS,
};

/** The tokens as a stylesheet, computed once per process: they don't change between requests. */
const tokens = designTokensCss();

/** Wraps every page in the HTML document. */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const environment = getAppEnv();
  const t = await getTranslations("environment");
  const look = await resolveHouseholdLook();
  return (
    // suppressHydrationWarning: the theme script sets data-theme before React hydrates, and React must not undo it.
    <html
      lang={locale}
      className={figtree.variable}
      suppressHydrationWarning
      {...{
        [THEME_DEFAULT_ATTRIBUTE]: look.theme === "auto" ? undefined : look.theme,
        [ACCENT_ATTRIBUTE]: look.accent === "teal" ? undefined : look.accent,
        [HEMISPHERE_ATTRIBUTE]: look.southern ? "south" : undefined,
      }}
    >
      <head>
        <ThemeScript />
        <style>{tokens}</style>
      </head>
      <body>
        <BootLoader />
        <NextIntlClientProvider>
          {/* OPS-6: outside production every page says which instance it is. */}
          <EnvironmentBanner
            environment={environment}
            label={environment === "prod" ? "" : t(environment)}
          />
          {children}
          {/* SET-5: blocks every page served over plain HTTP from anywhere but this machine. */}
          <InsecureContextNotice />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
