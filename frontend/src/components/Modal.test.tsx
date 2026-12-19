import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Modal from "./Modal";

/** A dialog with three tab stops, opened from a button that stays on the page. */
function Fixture({ onClose = () => {}, open = true }: { onClose?: () => void; open?: boolean }) {
  return (
    <>
      <button>Opener</button>
      {open && (
        <Modal label="Test dialog" onClose={onClose}>
          <button>First</button>
          <input aria-label="Middle" />
          <button>Last</button>
        </Modal>
      )}
    </>
  );
}

const tab = (shiftKey = false) => fireEvent.keyDown(document, { key: "Tab", shiftKey });

describe("Modal", () => {
  it("is announced as a modal dialog with a name", () => {
    render(<Fixture />);
    const dialog = screen.getByRole("dialog", { name: "Test dialog" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("moves focus into the dialog when it opens", () => {
    render(<Fixture />);
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
  });

  it("leaves focus alone when something inside already has autoFocus", () => {
    render(
      <Modal label="Autofocused" onClose={() => {}}>
        <button>First</button>
        <input aria-label="Preferred" autoFocus />
      </Modal>,
    );
    expect(screen.getByLabelText("Preferred")).toHaveFocus();
  });

  it("wraps Tab from the last control back to the first", () => {
    render(<Fixture />);
    screen.getByRole("button", { name: "Last" }).focus();
    tab();
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
  });

  it("wraps Shift+Tab from the first control to the last", () => {
    render(<Fixture />);
    screen.getByRole("button", { name: "First" }).focus();
    tab(true);
    expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();
  });

  it("stays out of the way in the middle of the dialog", () => {
    render(<Fixture />);
    const middle = screen.getByLabelText("Middle");
    middle.focus();
    tab();
    // The browser moves focus on an ordinary Tab; the trap must not interfere.
    expect(middle).toHaveFocus();
  });

  it("pulls focus back if it ends up outside while the dialog is open", () => {
    render(<Fixture />);
    screen.getByRole("button", { name: "Opener" }).focus();
    tab();
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("returns focus to whatever opened it", () => {
    const { rerender } = render(<Fixture open={false} />);
    screen.getByRole("button", { name: "Opener" }).focus();

    rerender(<Fixture open />);
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();

    rerender(<Fixture open={false} />);
    expect(screen.getByRole("button", { name: "Opener" })).toHaveFocus();
  });

  it("closes when the backdrop is clicked", () => {
    const onClose = vi.fn();
    const { container } = render(<Fixture onClose={onClose} />);
    fireEvent.mouseDown(container.querySelector(".modal-backdrop")!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not close when a drag that started inside ends on the backdrop", () => {
    const onClose = vi.fn();
    const { container } = render(<Fixture onClose={onClose} />);
    const backdrop = container.querySelector(".modal-backdrop")!;
    // mousedown lands on the dialog, bubbles to the backdrop: not a click away.
    fireEvent.mouseDown(screen.getByRole("dialog"));
    fireEvent.mouseUp(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores controls hidden from assistive technology", () => {
    render(
      <Modal label="With hidden" onClose={() => {}}>
        <button aria-hidden="true">Hidden</button>
        <button>Only real stop</button>
      </Modal>,
    );
    expect(screen.getByRole("button", { name: "Only real stop" })).toHaveFocus();
  });
});
