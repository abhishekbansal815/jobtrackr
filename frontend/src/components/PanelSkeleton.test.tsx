import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PanelSkeleton from "./PanelSkeleton";

describe("PanelSkeleton", () => {
  it("is announced by the name of the panel it stands in for", () => {
    render(<PanelSkeleton label="Needs a nudge" />);
    expect(screen.getByRole("region", { name: "Needs a nudge" })).toBeInTheDocument();
  });

  it("marks itself busy, so assistive technology knows more is coming", () => {
    render(<PanelSkeleton label="How it is going" />);
    expect(screen.getByRole("region", { name: "How it is going" })).toHaveAttribute("aria-busy", "true");
  });

  it("hides the decorative bars from assistive technology", () => {
    const { container } = render(<PanelSkeleton label="Needs a nudge" rows={4} />);
    const bars = container.querySelector(".skeleton-bars");
    expect(bars).toHaveAttribute("aria-hidden", "true");
    expect(bars?.querySelectorAll(".skeleton-bar")).toHaveLength(4);
  });
});
