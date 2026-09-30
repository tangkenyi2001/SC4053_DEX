// Display labels for provider ids. The backend id stays stable (e.g. "fynd" is matched in logic and
// tests); this only maps it to a human/brand label for the UI. "fynd" is our own Tycho-based native
// router, branded AlphaForce.

const LABELS: Record<string, string> = {
  fynd: "AlphaForce",
  okx: "OKX",
  "0x": "0x",
  binance: "Binance",
  lifi: "LI.FI",
};

/**
 * Every swap source the backend races (mirrors `build_providers` in
 * apps/backend/app/providers/__init__.py). The panel renders one row per source in this order so its
 * height is stable: sources that returned a quote fill in with their net output, and any that didn't
 * are shown as "No route" at the bottom. Keep in sync with the backend list by hand.
 */
export const SWAP_PROVIDER_IDS = ["fynd", "okx", "0x", "binance", "lifi"] as const;

/** Brand/display name for a provider id (falls back to a capitalized id). */
export function providerLabel(id: string): string {
  if (LABELS[id]) return LABELS[id];
  return id ? id[0].toUpperCase() + id.slice(1) : id;
}
