// feed-link.tsx: a feed's link, shown once after it is made or rotated: the address to copy into Google Calendar or
// Proton, a webcal link that opens Apple Calendar (or the device's calendar app), and a QR code for a phone.
"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { QrCode } from "@/components/qr-code";
import { TextField } from "@/components/text-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";

export interface FeedLinkProps {
  /** The feed's `https://…/feeds/<token>.ics` link. */
  readonly url: string;
  readonly onDone: () => void;
}

/** The link, with copy, open, and scan. */
export function FeedLink({ url, onDone }: FeedLinkProps) {
  const t = useTranslations("app.feeds.link");
  const [copied, setCopied] = useState(false);
  const webcal = url.replace(/^https?:/, "webcal:");
  return (
    <section aria-label={t("title")} className="flex flex-col gap-4 rounded-card border p-4">
      <h2 className="text-title">{t("title")}</h2>
      <p className="text-body text-text-muted">{t("once")}</p>
      <TextField
        label={t("address")}
        value={url}
        readOnly
        onFocus={(event) => {
          event.target.select();
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            // The clipboard needs a secure context (HTTPS or localhost); elsewhere the field above is selectable.
            void copyText(url).then(setCopied);
          }}
        >
          {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {copied ? t("copied") : t("copy")}
        </Button>
        {/* A link, not a button: it hands the feed to the device's calendar app. */}
        <a href={webcal} className={buttonVariants({ variant: "secondary" })}>
          {t("open")}
        </a>
      </div>
      <div className="flex items-center gap-4">
        <QrCode value={webcal} label={t("scan")} size={144} />
        <p className="text-body text-text-muted">{t("scanHint")}</p>
      </div>
      <Button type="button" className="self-start" onClick={onDone}>
        {t("done")}
      </Button>
    </section>
  );
}
