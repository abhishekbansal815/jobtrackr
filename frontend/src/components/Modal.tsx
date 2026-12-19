import type { ReactNode } from "react";
import { useDialog } from "../useDialog";

interface Props {
  /** Names the dialog for screen readers, e.g. "Status history". */
  label: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * The one modal dialog in the app: backdrop, card, and the keyboard handling
 * in useDialog. Having a single component keeps the accessibility wiring in
 * one place rather than repeated, and slightly differently, at each call site.
 */
export default function Modal({ label, onClose, children }: Props) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div
      className="modal-backdrop"
      // mousedown on the backdrop itself, so selecting text inside the dialog
      // and releasing outside it doesn't count as clicking away.
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div ref={ref} className="card modal" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
