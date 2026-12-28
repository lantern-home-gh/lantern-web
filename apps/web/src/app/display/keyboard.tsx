// keyboard.tsx: the display's keyboard dock: the OnScreenKeyboard at the bottom of the screen while a text field
// someone tapped has the focus, typing into it as a person would, so React's onChange sees every key.

// Pi displays ship no system keyboard, so without this nothing on them could be typed
// (docs/decisions/232-on-screen-keyboard.md).
"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { OnScreenKeyboard } from "@/components/on-screen-keyboard";
import { editFor, layoutFor, startsSentence, type KeyPress } from "@/lib/keyboard-edit";

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** The input types the keyboard types into: the ones with a text selection, which `setRangeText` needs. */
const TEXT_TYPES = new Set(["text", "search", "url", "tel", "password"]);

/**
 * Whether something is a field the keyboard types into: a writable text input or textarea, outside anything marked
 * `data-keyboard="off"`.
 *
 * @param target - What got the focus or the tap.
 * @returns True for such a field.
 */
function isTextField(target: EventTarget | null): target is TextField {
  const field =
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && TEXT_TYPES.has(target.type));
  return (
    field &&
    !target.readOnly &&
    !target.disabled &&
    target.closest('[data-keyboard="off"]') === null
  );
}

/**
 * The dock, mounted once by the display's shell. It renders into an element of its own made each time it docks, at
 * the end of the body: a modal dialog opened before then has marked the rest of the page inert and treats a press
 * outside itself as dismissing it, but leaves alone an element added after it opened.
 *
 * Side effects while docked: `inputmode="none"` on the field (so no system keyboard competes), and `data-keyboard`
 * and `--keyboard-inset` on `<html>`, which globals.css uses to keep the screen and any dialog above the keyboard.
 *
 * @param props - Whether the display has its keyboard on.
 * @param props.enabled - The display's `onScreenKeyboard` setting.
 */
export function KeyboardDock({ enabled }: { readonly enabled: boolean }) {
  const t = useTranslations("display.keyboard");
  const layout = layoutFor(useLocale());
  // The field the keyboard is up for, and the element it renders into (see above).
  const [docked, setDocked] = useState<{ field: TextField; host: HTMLElement } | null>(null);
  const [shift, setShift] = useState(true);
  const [page, setPage] = useState<"letters" | "symbols">("letters");
  const boardRef = useRef<HTMLDivElement>(null);
  const tappedRef = useRef<EventTarget | null>(null);

  useEffect(() => {
    if (!enabled) return;
    // The field the keyboard is up for, kept here as well as in state so the listeners read it as it is now.
    let current: TextField | null = null;
    const dock = (target: TextField) => {
      if (target !== current) {
        const host = document.createElement("div");
        host.dataset.keyboardHost = "";
        setDocked({ field: target, host });
      }
      current = target;
      setShift(startsSentence(target.value, target.selectionStart ?? target.value.length));
      setPage("letters");
    };
    // Only a field someone touched brings the keyboard up: a dialog that focuses its first field as it opens would
    // otherwise cover half the screen before anyone means to type, which is also how a phone's keyboard behaves.
    const onPointerDown = (event: PointerEvent) => {
      tappedRef.current = event.target;
      if (isTextField(event.target) && event.target === document.activeElement) dock(event.target);
    };
    const onFocusIn = (event: FocusEvent) => {
      // A tapped field, or the next field while the keyboard is up (Tab moving on), keeps it up.
      if (isTextField(event.target) && (event.target === tappedRef.current || current !== null)) {
        dock(event.target);
      }
    };
    const onFocusOut = (event: FocusEvent) => {
      if (isTextField(event.relatedTarget)) return;
      current = null;
      setDocked(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      setDocked(null);
    };
  }, [enabled]);

  // The host goes in at the end of the body once docked, after any dialog the field is in opened (see above).
  useEffect(() => {
    if (docked === null) return;
    const { field, host } = docked;
    document.body.append(host);
    const mode = field.getAttribute("inputmode");
    field.setAttribute("inputmode", "none");
    const root = document.documentElement;
    root.dataset.keyboard = "open";
    return () => {
      if (mode === null) field.removeAttribute("inputmode");
      else field.setAttribute("inputmode", mode);
      delete root.dataset.keyboard;
      root.style.removeProperty("--keyboard-inset");
      host.remove();
    };
  }, [docked]);

  // How much of the screen the keyboard covers, from its top edge down, for globals.css.
  useEffect(() => {
    const element = boardRef.current;
    if (element === null) return;
    const measure = () => {
      const inset = Math.max(0, window.innerHeight - element.getBoundingClientRect().top);
      document.documentElement.style.setProperty("--keyboard-inset", `${String(inset)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [docked]);

  if (docked === null) return null;
  const { field } = docked;

  const press = (key: KeyPress) => {
    if (!field.isConnected) {
      setDocked(null);
      return;
    }
    const edit = editFor(
      {
        value: field.value,
        start: field.selectionStart ?? field.value.length,
        end: field.selectionEnd ?? field.value.length,
        multiline: field instanceof HTMLTextAreaElement,
      },
      key,
    );
    if (edit.kind === "submit") {
      // The field keeps the focus, so the next entry can follow straight away.
      field.form?.requestSubmit();
      // A form usually empties the field as it submits (quick add does), which no key did: shift follows the field
      // once React has rendered that.
      requestAnimationFrame(() => {
        setShift(startsSentence(field.value, field.selectionStart ?? field.value.length));
      });
      return;
    }
    if (edit.kind === "none") return;
    // setRangeText doesn't honour maxlength, as typing does.
    const grows = edit.text.length - (edit.end - edit.start);
    if (field.maxLength >= 0 && field.value.length + grows > field.maxLength) return;
    field.setRangeText(edit.text, edit.start, edit.end, "end");
    // A bubbling input event: React's onChange listens for it, and sees the value changed under it.
    field.dispatchEvent(new Event("input", { bubbles: true }));
    setShift(startsSentence(field.value, field.selectionStart ?? field.value.length));
  };

  return createPortal(
    <div ref={boardRef} className="fixed inset-x-0 bottom-0 z-[60] portrait:bottom-14">
      <OnScreenKeyboard
        layout={layout}
        page={page}
        shift={shift}
        labels={{
          keyboard: t("label"),
          shift: t("shift"),
          backspace: t("backspace"),
          space: t("space"),
          enter: t("enter"),
          hide: t("hide"),
          symbols: t("symbols"),
          letters: t("letters"),
        }}
        onKey={press}
        onShift={() => {
          setShift((current) => !current);
        }}
        onPage={setPage}
        onHide={() => {
          field.blur();
          setDocked(null);
        }}
      />
    </div>,
    docked.host,
  );
}
