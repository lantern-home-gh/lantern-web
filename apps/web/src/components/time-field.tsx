// time-field.tsx: a labelled time field: the platform's own time entry, and a button that opens a grid of times every
// 15 minutes in the household's clock, the large touch grid SPEC Section 8.4 asks for on the display.
"use client";

import { Temporal } from "@app/shared";
import { ClockIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Every quarter hour of a day, the grid's choices. */
const QUARTERS = Array.from({ length: 96 }, (_, index) =>
  Temporal.PlainTime.from({ hour: Math.floor(index / 4), minute: (index % 4) * 15 }),
);

export interface TimeFieldProps {
  readonly label: string;
  /** `HH:MM` in 24-hour form, as `<input type="time">` keeps it, or empty. */
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  /** Names the button that opens the grid. */
  readonly pickLabel: string;
  /**
   * Names a button that empties the field, shown while it holds a time; without it there is none. iPad Safari's own
   * time entry can't be emptied once set, and shows the current time while empty.
   */
  readonly clearLabel?: string;
  readonly error?: string;
}

/** The field: a time input with a clock button inside its border. */
export function TimeField({
  label,
  value,
  onValueChange,
  locale,
  hourCycle,
  pickLabel,
  clearLabel,
  error,
}: TimeFieldProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const format: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
  };
  return (
    <Field data-invalid={error === undefined ? undefined : true}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          type="time"
          value={value}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={error === undefined ? undefined : `${id}-error`}
          onChange={(event) => {
            onValueChange(event.target.value);
          }}
          // min-w-0 and no native appearance let two fields share a row: iPad Safari otherwise keeps a time input at
          // its own width, past its column.
          className="min-w-0 appearance-none text-left [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-date-and-time-value]:text-left"
        />
        <InputGroupAddon align="inline-end">
          {clearLabel !== undefined && value !== "" && (
            <InputGroupButton
              size="icon-xs"
              aria-label={clearLabel}
              onClick={() => {
                onValueChange("");
              }}
            >
              <XIcon />
            </InputGroupButton>
          )}
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<InputGroupButton size="icon-xs" aria-label={pickLabel} />}>
              <ClockIcon />
            </PopoverTrigger>
            <PopoverContent className="w-64 p-1" align="end">
              <div
                role="listbox"
                aria-label={label}
                className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto p-1"
              >
                {QUARTERS.map((time) => {
                  const text = time.toString({ smallestUnit: "minute" });
                  const chosen = text === value;
                  return (
                    <Button
                      key={text}
                      role="option"
                      aria-selected={chosen}
                      variant={chosen ? "default" : "ghost"}
                      size="sm"
                      // The chosen time scrolls into view when the grid opens.
                      ref={
                        chosen ? (button) => button?.scrollIntoView({ block: "center" }) : undefined
                      }
                      onClick={() => {
                        onValueChange(text);
                        setOpen(false);
                      }}
                    >
                      {time.toLocaleString(locale, format)}
                    </Button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
      {error !== undefined && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
