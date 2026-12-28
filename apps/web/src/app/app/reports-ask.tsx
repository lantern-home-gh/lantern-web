// reports-ask.tsx: the one-time question to an admin of a household that hasn't answered Send usage and error reports,
// at the top of every screen until they do.

// TEL-1 (#1872, SPEC Section 6.21). A household set up before TEL-1, or while its install sent reports nowhere, never
// saw the setup step; it sends nothing until an admin answers here. Never on the free plan, which always sends, never
// where reports go nowhere, and never in the demo, which has nowhere to send.
"use client";

import type { MeResponse } from "@app/shared";
import { ReportsNotice } from "@/components/reports/reports-notice";
import { useHousehold } from "@/lib/queries";
import { useReportsNoticeWords } from "@/lib/reports-words";
import { useSetReports } from "@/lib/reports-writes";

/**
 * The question, while it waits for an admin's answer.
 *
 * @param props - Who's signed in.
 * @param props.me - The signed-in person.
 */
export function ReportsAsk({ me }: { readonly me: MeResponse }) {
  const words = useReportsNoticeWords();
  const set = useSetReports();
  const reports = useHousehold().data?.reports;
  const waiting =
    me.member?.role === "admin" &&
    reports !== undefined &&
    reports.available &&
    !reports.alwaysOn &&
    !reports.answered;
  if (!waiting) return null;
  return (
    <ReportsNotice
      words={words}
      onAnswer={(on) => {
        set.mutate({ on });
      }}
      pending={set.isPending}
      failed={set.isError}
    />
  );
}
