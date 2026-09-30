// ABI fragments for AggregatorRouter. Keep in sync with packages/contracts/src/AggregatorRouter.sol.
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
  {
    // Cross-chain settlement. No tokenOut/minOut: the output lands on the destination chain and is
    // enforced by the bridge's own calldata (toAmountMin), not on-chain here. `bridgeAmount` is the
    // fromAmount the bridge calldata was built for; fee = amountIn - bridgeAmount (capped by feeBps).
    type: "function",
    name: "executeBridge",
    stateMutability: "payable",
    inputs: [
      {
        name: "p",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "bridgeAmount", type: "uint256" },
          { name: "target", type: "address" },
          { name: "allowanceTarget", type: "address" },
          { name: "callData", type: "bytes" },
          { name: "value", type: "uint256" },
          { name: "deadline", type: "uint256" },
          { name: "toChainId", type: "uint256" },
          { name: "tokenOut", type: "address" },
        ],
      },
    ],
    outputs: [],
  },
] as const;
