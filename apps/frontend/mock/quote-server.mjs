// Dev-only mock of the backend POST /quote endpoint, so the frontend quote card
// can be exercised without running the real Python backend (your teammate's area).
// Zero dependencies — Node's built-in http. Run: `npm run mock` (from apps/frontend).
//
// It mimics the real contract: CORS headers + OPTIONS preflight, and a JSON body
// shaped exactly like apps/backend/app/models.py -> QuoteResponse (mirrored in
// apps/frontend/src/types/quote.ts). Amounts are integer strings in smallest units.

import { createServer } from "node:http";

const PORT = 8000;
const ORIGIN = "http://localhost:5173";

// A placeholder settlement target + calldata so the shape is complete. These are
// NOT executable — the mock is for UI only; real calldata comes from the backend.
const TARGET = "0x1111111254EEB25477B68fb85Ed929f73A960582"; // 1inch router (illustrative)
const CALLDATA = "0x"; // empty; execution is disabled without a deployed router anyway
const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F"; // intermediate hop token (mock)

const SYMBOLS = {
  "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": "WETH",
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": "USDC",
  "0x6b175474e89094c44da98b954eedeac495271d0f": "DAI",
  "0xdac17f958d2ee523a2206206994597c13d831ec7": "USDT",
};
const sym = (a) => SYMBOLS[(a || "").toLowerCase()];

const USDT = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const hop = (tin, tout, protocol, split, pool = "0x0") => ({
  token_in: tin,
  token_in_symbol: sym(tin),
  token_out: tout,
  token_out_symbol: sym(tout),
  protocol,
  pool,
  split,
});

/**
 * Tycho/fynd route scenarios (projected Solution.swaps). Pick one with
 * `MOCK_ROUTE=<name> npm run mock`. Default: `detour`.
 *   direct  — single hop, 100%
 *   split   — parallel direct pools (60% / 40%)
 *   detour  — 70% direct + 30% via DAI (2 lanes)
 *   triple  — 3 lanes: 50% direct, 30% via DAI, 20% via USDT
 */
const SCENARIOS = {
  direct: (i, o) => [hop(i, o, "uniswap_v3", 1)],
  split: (i, o) => [hop(i, o, "uniswap_v3", 0.6), hop(i, o, "sushiswap", 0.4)],
  detour: (i, o) => [
    hop(i, o, "uniswap_v3", 0.7),
    hop(i, DAI, "uniswap_v2", 0.3),
    hop(DAI, o, "curve", 0.3),
  ],
  triple: (i, o) => [
    hop(i, o, "uniswap_v3", 0.5),
    hop(i, DAI, "uniswap_v2", 0.3),
    hop(DAI, o, "curve", 0.3),
    hop(i, USDT, "balancer_v2", 0.2),
    hop(USDT, o, "curve", 0.2),
  ],
};

const SCENARIO = process.env.MOCK_ROUTE && SCENARIOS[process.env.MOCK_ROUTE] ? process.env.MOCK_ROUTE : "detour";
const WINNERS = ["fynd", "okx", "zerox", "binance", "lifi"];
const WINNER = WINNERS.includes(process.env.MOCK_WINNER) ? process.env.MOCK_WINNER : "fynd";

function mockRoute(tokenIn, tokenOut) {
  return { hops: SCENARIOS[SCENARIO](tokenIn, tokenOut) };
}

function bigFloor(n, d) {
  return n / d; // BigInt division already floors toward zero for positives
}

/** Build a plausible NormalizedQuote for a given provider + net factor. */
function candidate(provider, amountIn, netFactorBps) {
  // Illustrative rate: treat as WETH(18) -> USDC(6): out = amountIn * 3000 / 1e12.
  // For other pairs the numbers are just plausible filler — fine for UI observation.
  const grossOut = bigFloor(amountIn * 3000n, 10n ** 12n);
  const gasEstimate = 180000 + Math.floor(Math.random() * 40000);
  const gasCost = bigFloor(grossOut * 15n, 10000n); // ~0.15% of out as gas, in token_out
  // Apply a small per-provider spread so ranking-by-net is visible.
  const adjGross = bigFloor(grossOut * BigInt(netFactorBps), 10000n);
  const net = adjGross - gasCost;
  return {
    provider,
    amount_out: adjGross.toString(),
    gas_estimate: gasEstimate,
    gas_cost_in_token_out: gasCost.toString(),
    net_output: net.toString(),
    target_contract: TARGET,
    call_data: CALLDATA,
    value: "0",
    allowance_target: TARGET,
    price_impact_bps: 8 + Math.floor(Math.random() * 20),
  };
}

function buildResponse(req) {
  const amountIn = BigInt(req.amount_in || "0");
  const slippageBps = BigInt(req.slippage_bps ?? 50);
  const deadlineSeconds = Number(req.deadline_seconds ?? 600);

  // The real backend roster. MOCK_WINNER picks who wins (default fynd); fynd always
  // carries the route regardless of who wins, so we can exercise Framing A (best price
  // via another provider, graph still shows fynd's route).
  const factors = { fynd: 9990, okx: 9992, zerox: 9988, binance: 9985, lifi: 9990 };
  factors[WINNER] = 10015; // ensure the chosen provider ranks first on net output

  const fynd = candidate("fynd", amountIn, factors.fynd);
  fynd.route = mockRoute(req.token_in, req.token_out);
  const candidates = [
    fynd,
    candidate("okx", amountIn, factors.okx),
    candidate("zerox", amountIn, factors.zerox),
    candidate("binance", amountIn, factors.binance),
    candidate("lifi", amountIn, factors.lifi),
  ].sort((a, b) => (BigInt(a.net_output) < BigInt(b.net_output) ? 1 : -1));

  const winner = candidates[0];
  const expected = BigInt(winner.amount_out);
  const minimum = bigFloor(expected * (10000n - slippageBps), 10000n);

  return {
    winner,
    expected_output: expected.toString(),
    minimum_output: minimum.toString(),
    target_contract: winner.target_contract,
    call_data: winner.call_data,
    value: winner.value,
    deadline: Math.floor(Date.now() / 1000) + deadlineSeconds,
    candidates,
  };
}

const server = createServer((httpReq, res) => {
  res.setHeader("Access-Control-Allow-Origin", ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (httpReq.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }

  if (httpReq.method === "POST" && httpReq.url === "/quote") {
    let body = "";
    httpReq.on("data", (c) => (body += c));
    httpReq.on("end", () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        // Simulate the real race taking a moment (lets you see the loading state).
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(buildResponse(parsed)));
        }, 350);
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ detail: `bad request: ${e.message}` }));
      }
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ detail: "not found" }));
});

server.listen(PORT, () => {
  console.log(
    `mock /quote listening on http://localhost:${PORT} (CORS: ${ORIGIN}) — route: ${SCENARIO}, winner: ${WINNER}`,
  );
  console.log(`  MOCK_ROUTE=${Object.keys(SCENARIOS).join("|")}  MOCK_WINNER=${WINNERS.join("|")}`);
});
