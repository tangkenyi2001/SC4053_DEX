import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsPopover } from "./SettingsPopover";

function setup(slippageBps = 50) {
  const onSlippageChange = vi.fn();
  const onDeadlineChange = vi.fn();
  render(
    <SettingsPopover
      slippageBps={slippageBps}
      deadlineSeconds={600}
      onSlippageChange={onSlippageChange}
      onDeadlineChange={onDeadlineChange}
    />,
  );
  return { onSlippageChange, onDeadlineChange };
}

describe("SettingsPopover", () => {
  it("shows the current slippage on the trigger", () => {
    setup(50);
    expect(screen.getByText("0.50% slippage")).toBeInTheDocument();
  });

  it("selects a preset slippage", async () => {
    const { onSlippageChange } = setup(50);
    await userEvent.click(screen.getByText("0.50% slippage"));
    await userEvent.click(screen.getByRole("button", { name: "1%" }));
    expect(onSlippageChange).toHaveBeenCalledWith(100);
  });

  it("accepts a custom slippage value", async () => {
    const { onSlippageChange } = setup(50);
    await userEvent.click(screen.getByText("0.50% slippage"));
    const input = screen.getByPlaceholderText("Custom");
    await userEvent.type(input, "2");
    expect(onSlippageChange).toHaveBeenCalledWith(200);
  });

  it("changes the deadline", async () => {
    const { onDeadlineChange } = setup(50);
    await userEvent.click(screen.getByText("0.50% slippage"));
    const mins = screen.getByDisplayValue("10");
    await userEvent.clear(mins);
    await userEvent.type(mins, "5");
    expect(onDeadlineChange).toHaveBeenCalled();
  });

  it("warns on high slippage", async () => {
    setup(400); // > 300 bps
    await userEvent.click(screen.getByText("4.00% slippage"));
    expect(screen.getByText(/High slippage/)).toBeInTheDocument();
  });
});
