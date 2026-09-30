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

/** Brand/display name for a provider id (falls back to a capitalized id). */
export function providerLabel(id: string): string {
  if (LABELS[id]) return LABELS[id];
  return id ? id[0].toUpperCase() + id.slice(1) : id;
}
