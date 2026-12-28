// screen-report.ts: the display tells the server its screen's size in device pixels when it loads, so photos are
// rendered for the largest screen they're shown on, trying again while the server can't be reached.
"use client";

import { ApiError, apiFetch, type DeviceScreen } from "@app/shared";
import { useEffect } from "react";
import * as z from "zod";

/** The first wait before trying again, doubled after each failure. */
const FIRST_RETRY_MS = 1000;
/** The longest wait between two tries: a display that started before its network was up keeps trying, slowly. */
const MAX_RETRY_MS = 5 * 60_000;

/** A screen as the browser describes it: CSS pixels, and how many device pixels each one is. */
export interface BrowserScreen {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

/**
 * A screen in device pixels. Browser zoom changes CSS pixels and the pixel ratio together, so their product is the
 * panel's own resolution whatever the zoom.
 *
 * @param screen - The screen's CSS size and pixel ratio.
 * @returns Its width and height in device pixels, rounded.
 */
export function deviceScreen(screen: BrowserScreen): DeviceScreen {
  return {
    width: Math.round(screen.width * screen.pixelRatio),
    height: Math.round(screen.height * screen.pixelRatio),
  };
}

/**
 * How long to wait before the next try.
 *
 * @param failures - The tries that have failed so far.
 * @returns The wait in milliseconds: a second, doubling, at most five minutes.
 */
export function retryDelay(failures: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);
}

/**
 * Whether a failed report is worth trying again: only when the failure may pass on its own. A network failure (fetch's
 * TypeError) or a 5xx is; a 4xx (a revoked display, or a size refused) and anything else, such as a response that
 * doesn't parse, are not, since trying again would only fail the same way.
 *
 * @param error - What the report threw.
 * @returns True to try again after the next delay.
 */
export function shouldRetryReport(error: unknown): boolean {
  if (error instanceof ApiError) return error.problem.status >= 500;
  return error instanceof TypeError;
}

/**
 * Reports this display's screen once it loads, and again for another device id (paired anew). A failure that may pass
 * (`shouldRetryReport`) is tried again with a backoff; any other ends it until the next load.
 *
 * Side effects: `PUT /api/v1/devices/current/screen`, which records the size on the device's row.
 *
 * @param deviceId - This display's id.
 */
export function useReportScreen(deviceId: string): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const body = deviceScreen({
      width: window.screen.width,
      height: window.screen.height,
      pixelRatio: window.devicePixelRatio,
    });
    const report = (failures: number) => {
      apiFetch(z.undefined(), "/devices/current/screen", { method: "PUT", body }).catch(
        (error: unknown) => {
          if (stopped || !shouldRetryReport(error)) return;
          timer = setTimeout(
            () => {
              report(failures + 1);
            },
            retryDelay(failures + 1),
          );
        },
      );
    };
    report(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [deviceId]);
}
