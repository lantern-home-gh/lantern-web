// demo-unavailable.tsx: in the browser demo, a toast whenever something asks for what the demo leaves out, instead of
// the screen's own "couldn't save" or "couldn't load", which would read as a fault.
"use client";

// The demo's server answers the routes it leaves out with the problem `demo_unavailable` (src/demo/choices.ts). This
// watches every write and read the app makes, so each button that reaches one says why in the same words, without
// every screen learning about the demo.

import { ApiError } from "@app/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";

/**
 * Whether an error is the demo's answer for something it leaves out.
 *
 * @param error - What a write or read failed with.
 * @returns True for a `demo_unavailable` problem.
 */
export function isDemoUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.problem.code === "demo_unavailable";
}

/**
 * Shows one toast, "Not available in the demo", for each write or read that fails with `demo_unavailable`; rendered
 * inside the app's query client by the demo alone. It renders nothing itself.
 *
 * @returns Nothing.
 */
export function DemoUnavailableToasts(): null {
  const t = useTranslations("app.demo");
  const client = useQueryClient();
  useEffect(() => {
    // One id, so a retry or two buttons in a row don't stack the same toast.
    const tell = (error: unknown) => {
      if (isDemoUnavailable(error)) toast(t("unavailable"), { id: "demo-unavailable" });
    };
    const writes = client.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") tell(event.action.error);
    });
    const reads = client.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") tell(event.action.error);
    });
    return () => {
      writes();
      reads();
    };
  }, [client, t]);
  return null;
}
