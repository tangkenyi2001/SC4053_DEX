// ABI fragment for AggregatorRouter.executeSwap. Keep in sync with packages/contracts.
export const aggregatorRouterAbi = [
  {
    type: "function",
    name: "executeSwap",
    stateMutability: "payable",
    inputs: [
      {
        name: "p",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "tokenOut", type: "address" },
          { name: "minOut", type: "uint256" },
          { name: "target", type: "address" },
          { name: "allowanceTarget", type: "address" },
          { name: "callData", type: "bytes" },
          { name: "value", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
] as const;
