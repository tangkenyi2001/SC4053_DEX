Act as a senior Web3 system architect and full-stack software engineer. Please generate a detailed `architecture.md` document and a production-ready monorepo project scaffolding for the DEX aggregator system described below.

### Project Overview
We are building a Meta-DEX Aggregator. On our off-chain backend, we maintain an internal router (`fynd`) alongside an external API router that queries third-party aggregator APIs (e.g., OKX, Uniswap, 1inch) in parallel. The engine compares quotes based on net output (token output minus estimated gas cost) and selects the cheapest route. 

**Core Constraint:** We do NOT build or execute custom multi-hop/split-route smart contracts on-chain ourselves. Instead, our off-chain backend simply selects the best provider (OKX, Fynd/Tycho, etc.) and returns their target contract address and pre-built calldata to the frontend for direct execution.

### Tech Stack & System Components

1. **Frontend (React + Vite):**
   - User UI: Token pair selection, amount input, slippage/deadline settings, and wallet connection.
   - Quote Transparency: Display the winning provider, output amount, price impact, and estimated gas.
   - Transaction Execution: Direct call to the winning contract using the backend-supplied calldata and target contract address.

2. **Off-Chain Backend Engine:**
   - **Parallel Solver:** Queries the `fynd` solver and external APIs (OKX, Uniswap, etc.) concurrently with strict timeout/fallback handling.
   - **Net Output Solver:** Normalizes and ranks quotes using:
     $$\text{Net Output} = \text{Amount}_{\text{out}} - \text{Estimated Gas Cost (denominated in token out)}$$
   - **Payload Constructor:** Returns `targetContract`, `calldata`, `value`, `expectedOutput`, and `minimumOutput` based on the user's slippage settings.

3. **Testing & Infrastructure Framework:**
   - **Backend Unit Tests:** Test suite for quote ranking, timeout handling, and net output arithmetic.
   - **On-Chain Fork Tests:** Foundry/Hardhat configuration for mainnet fork testing to simulate and verify the execution of returned calldata against live mainnet state.

### Required Deliverables

1. **`architecture.md`**: Complete system architecture, data flow diagram, off-chain optimization strategy, and a Mermaid sequence diagram detailing the request lifecycle (User -> Frontend -> Backend Parallel Race -> Return Winning Payload -> Direct On-Chain Call). I want it in mermaid.
2. **Monorepo Directory Scaffolding**: Folder tree and file boilerplate for a monorepo structure containing:
   - `apps/frontend` (React + Vite + Wagmi/Viem)
   - `apps/backend` (Express/Fastify API service with parallel provider race logic)
   - `packages/contracts` (Foundry fork simulation test suite)


