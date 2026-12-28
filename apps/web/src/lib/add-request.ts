// add-request.ts: a screen opened from Home's quick add runs its own add once. `?add=1` in its address asks, and the
// screen drops it as it starts, so neither a reload nor Back runs it again.
"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { navigate } from "./navigation";

/** The query parameter Home's quick add sets. */
export const ADD_PARAM = "add";

/**
 * A path that asks its screen to start adding.
 *
 * @param path - The screen's path, from `screenPath`.
 * @returns The path with `?add=1`.
 */
export function addPath(path: string): string {
  return `${path}?${ADD_PARAM}=1`;
}

/**
 * Runs a screen's own add once when its address asks for one, as soon as the screen can, after taking the request out
 * of the address in place.
 *
 * @param run - The screen's add: its editor or its quick-add field, which asks a display for a PIN where it must.
 * @param ready - Whether the screen can add yet, such as once its slots or its list have loaded.
 * Side effects: replaces the address without `add`, then runs `run`.
 */
export function useAddRequest(run: () => void, ready = true): void {
  const requested = useSearchParams().get(ADD_PARAM) === "1";
  const ran = useRef(false);
  useEffect(() => {
    if (!requested || !ready || ran.current) return;
    ran.current = true;
    const search = new URLSearchParams(window.location.search);
    search.delete(ADD_PARAM);
    const query = search.toString();
    navigate(`${window.location.pathname}${query === "" ? "" : `?${query}`}`, { replace: true });
    run();
  }, [requested, ready, run]);
}
