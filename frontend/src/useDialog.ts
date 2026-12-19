import { useEffect, useRef } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/**
 * Makes a modal dialog behave like one for keyboard and screen-reader users:
 * focus moves in when it opens, stays inside while it is open, and returns to
 * whatever opened it on close. Escape closes it.
 *
 * Without this, `aria-modal="true"` is a lie: a screen reader is told the rest
 * of the page is inert while Tab can still walk straight out of the dialog and
 * operate the page behind it.
 *
 * Returns a ref to put on the dialog element.
 */
export function useDialog<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);

  // Read during the first render, before React commits the dialog and honours
  // any autoFocus inside it. By the time effects run, the element that opened
  // the dialog may no longer be the active one.
  const opener = useRef<HTMLElement | null>(null);
  if (opener.current === null) opener.current = document.activeElement as HTMLElement | null;

  // Held in a ref so an inline onClose, recreated on every render, doesn't
  // re-run the effect and yank focus back to the first field as the user types.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    // Skip anything hidden from the accessibility tree, so it can't become an
    // invisible tab stop. This deliberately checks attributes rather than
    // offsetParent: layout-based checks are correct only in a real browser,
    // and the tests for this behaviour run in jsdom, which does no layout.
    const focusable = () =>
      [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.closest("[hidden], [aria-hidden='true'], [inert]") === null,
      );

    // Something inside may already have autoFocus; don't fight it.
    if (!dialog.contains(document.activeElement)) (focusable()[0] ?? dialog).focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        close.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;

      const items = focusable();
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !dialog.contains(active);
      if (e.shiftKey ? active === first || outside : active === last || outside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      // Back to the control that opened it, if it is still on the page: after
      // deleting a row, for instance, its buttons are gone.
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, []);

  return ref;
}
