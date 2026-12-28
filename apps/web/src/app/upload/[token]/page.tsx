// page.tsx: /upload/<token>, an upload link's page for a relative without a login: Lantern's mark, then the form that
// sends photos to the household, to wait for an adult's approval.

import type { Metadata } from "next";
import { LanternMark } from "@/components/lantern-mark";
import { UploadForm } from "./upload-form";

// The token decides everything the page shows, read in the browser; never indexed, as a private link's page.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The page. It needs no session: the token in its address is the relative's only credential, and the form reads the
 * household's name through it.
 *
 * @param props - The page's address.
 * @param props.params - The link's token.
 * @returns The page.
 */
export default async function UploadPage({
  params,
}: {
  readonly params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-4 py-12">
      <LanternMark size={56} />
      <UploadForm token={token} />
    </main>
  );
}
