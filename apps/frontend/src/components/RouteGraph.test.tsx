import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { RouteGraph } from "./RouteGraph";
import type { RouteInfo } from "@/types/quote";

const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F";

const route: RouteInfo = {
  hops: [
    { token_in: WETH, token_out: USDC, protocol: "uniswap_v3", pool: "0xpool1", split: 0.7 },
    { token_in: WETH, token_out: DAI, protocol: "uniswap_v2", pool: "0xpool2", split: 0.3 },
    { token_in: DAI, token_out: USDC, protocol: "curve", pool: "0xpool3", split: 0.3 },
  ],
};

describe("RouteGraph", () => {
  it("renders an SVG graph for a route", () => {
    const { container } = render(<RouteGraph route={route} sourceAddr={WETH} targetAddr={USDC} />);
    expect(container.querySelector('svg[role="img"]')).toBeInTheDocument();
  });

  it("renders nothing for an empty route", () => {
    const { container } = render(
      <RouteGraph route={{ hops: [] }} sourceAddr={WETH} targetAddr={USDC} />,
    );
    expect(container.querySelector("svg")).toBeNull();
  });

  it("falls back to a monogram when a node logo fails to load", () => {
    const { container } = render(<RouteGraph route={route} sourceAddr={WETH} targetAddr={USDC} />);
    const image = container.querySelector("image");
    expect(image).toBeInTheDocument();
    fireEvent.error(image!);
    // After the error the node re-renders; the SVG is still present.
    expect(container.querySelector('svg[role="img"]')).toBeInTheDocument();
  });

  it("uses a custom logo resolver when provided", () => {
    const { container } = render(
      <RouteGraph
        route={route}
        sourceAddr={WETH}
        targetAddr={USDC}
        resolveLogo={() => "https://x/custom.png"}
      />,
    );
    expect(container.querySelector("image")).toBeInTheDocument();
  });
});
