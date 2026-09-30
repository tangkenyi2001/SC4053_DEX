import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChainSelect } from "./ChainSelect";

describe("ChainSelect", () => {
  it("shows the active chain name", () => {
    render(<ChainSelect value={1} onChange={() => {}} />);
    expect(screen.getByText("Ethereum")).toBeInTheDocument();
  });

  it("shows a placeholder for an unknown chain", () => {
    render(<ChainSelect value={999} onChange={() => {}} />);
    expect(screen.getByText("Select chain")).toBeInTheDocument();
  });

  it("opens the list and selects a chain", async () => {
    const onChange = vi.fn();
    render(<ChainSelect value={1} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /Ethereum/ }));
    await userEvent.click(screen.getByText("Arbitrum"));
    expect(onChange).toHaveBeenCalledWith(42161);
  });
});
