// error.tsx: the wall display's error boundary: a screen that fails to draw is reported as an error, while the
// household sends reports, and shows Try again and Reload in its place.

"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { ScreenError } from "@/components/screen-error";
import { reportError } from "@/lib/reports";

/**
 * The boundary's fallback.
 *
 * @param props - From Next.js.
 * @param props.error - What was thrown.
 * @param props.reset - Draws the segment again.
 */
export default function DisplayError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  const t = useTranslations("common.screenError");
  useEffect(() => {
    reportError(error);
  }, [error]);
  return (
    <ScreenError
      words={{ title: t("title"), body: t("body"), retry: t("retry"), reload: t("reload") }}
      onRetry={reset}
      onReload={() => {
        window.location.reload();
      }}
    />
  );
}
