import { formatUnits } from "viem";

/** Format an integer-string smallest-unit amount for display. */
export function formatAmount(amount: string, decimals = 18, maxFrac = 6): string {
  try {
    const full = formatUnits(BigInt(amount), decimals);
    const [whole, frac = ""] = full.split(".");
    return frac ? `${whole}.${frac.slice(0, maxFrac)}` : whole;
  } catch {
    return amount;
  }
}

export function formatBps(bps: number | null | undefined): string {
  if (bps == null) return "—";
  return `${(bps / 100).toFixed(2)}%`;
}
