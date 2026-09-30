import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TokenBadge } from "./TokenBadge";

describe("TokenBadge", () => {
  it("renders a monogram when there is no logo", () => {
    render(<TokenBadge symbol="ABC" />);
    expect(screen.getByText("ABC")).toBeInTheDocument();
  });

  it("renders the logo image when a logoURI is given", () => {
    render(<TokenBadge symbol="WETH" logoURI="https://x/weth.png" />);
    expect(document.querySelector("img")).toBeInTheDocument();
  });

  it("falls back to the monogram when the image fails to load", () => {
    render(<TokenBadge symbol="XYZ" logoURI="https://x/broken.png" />);
    const img = document.querySelector("img")!;
    fireEvent.error(img);
    expect(screen.getByText("XYZ")).toBeInTheDocument();
  });
});
