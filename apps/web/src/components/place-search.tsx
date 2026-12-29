// place-search.tsx: a place search box: a field and a Search button, the matching places as a list to pick from, and
// the hint that nothing leaves the house until Search is pressed.

// The search itself is handed in, so the wizard, Settings, and the gallery each decide what it calls.
"use client";

import type { Place } from "@app/shared";
import { useRef, useState } from "react";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";

export interface PlaceSearchProps {
  /** Runs the search; rejects when the service can't be reached. */
  readonly search: (query: string) => Promise<readonly Place[]>;
  readonly onPick: (place: Place) => void;
  readonly labels: {
    readonly query: string;
    readonly hint: string;
    readonly search: string;
    readonly searching: string;
    readonly results: string;
    readonly empty: string;
    readonly unavailable: string;
  };
}

/** The search box and its results. */
export function PlaceSearch({ search, onPick, labels }: PlaceSearchProps) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<readonly Place[] | null>(null);
  const [state, setState] = useState<"idle" | "searching" | "unavailable">("idle");
  // Counts the searches started. Enter can start one while another is under way, and the answers can arrive out of
  // order, so only the latest search's answer is shown; a slower earlier one is dropped rather than overwriting it.
  const latestRef = useRef(0);

  async function run() {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    latestRef.current += 1;
    const searchNumber = latestRef.current;
    setState("searching");
    try {
      const found = await search(trimmed);
      if (searchNumber !== latestRef.current) return;
      setPlaces(found);
      setState("idle");
    } catch {
      if (searchNumber !== latestRef.current) return;
      setPlaces(null);
      setState("unavailable");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-2">
        <TextField
          className="flex-1"
          label={labels.query}
          description={labels.hint}
          value={query}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            // Enter searches here rather than submitting the form around it.
            if (event.key === "Enter") {
              event.preventDefault();
              void run();
            }
          }}
        />
        <Button
          type="button"
          variant="secondary"
          pending={state === "searching"}
          disabled={query.trim().length < 2}
          onClick={() => {
            void run();
          }}
        >
          {state === "searching" ? labels.searching : labels.search}
        </Button>
      </div>
      {state === "unavailable" && (
        <p role="alert" className="text-body text-member-coral-ink">
          {labels.unavailable}
        </p>
      )}
      {places !== null && places.length === 0 && (
        <p role="status" className="text-body text-text-muted">
          {labels.empty}
        </p>
      )}
      {places !== null && places.length > 0 && (
        <ul aria-label={labels.results} className="flex flex-col gap-2">
          {places.map((place) => (
            <li key={place.id}>
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  onPick(place);
                }}
              >
                {place.label}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
