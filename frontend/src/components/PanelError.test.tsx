import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PanelError from "./PanelError";

describe("PanelError", () => {
  it("keeps the panel's name, so the section is not silently missing", () => {
    render(<PanelError label="Needs a nudge" onRetry={() => {}} />);
    expect(screen.getByRole("region", { name: "Needs a nudge" })).toBeInTheDocument();
  });

  it("says that the section failed rather than showing nothing", () => {
    render(<PanelError label="How it is going" onRetry={() => {}} />);
    expect(screen.getByText(/could not be loaded/i)).toBeInTheDocument();
  });

  it("offers a retry that calls back", () => {
    const onRetry = vi.fn();
    render(<PanelError label="Needs a nudge" onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
