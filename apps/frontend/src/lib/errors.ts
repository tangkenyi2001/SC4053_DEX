/** User-facing error mapping for wallet/tx and quote failures. */

/** Error thrown by the quote fetch, carrying the HTTP status for friendly handling. */
export class QuoteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "QuoteError";
    this.status = status;
  }
}

/** Turn a quote fetch failure into a short, human message. */
export function humanizeQuoteError(err: unknown): string {
  if (err instanceof QuoteError) {
    if (err.status === 502) return "No route found for this pair and amount right now.";
    if (err.status === 503) return err.message; // carries a specific reason (e.g. rate-limited)
    if (err.status === 400) return "Invalid swap request — check the amount and tokens.";
    if (err.status >= 500) return "The quote engine is unavailable. Try again shortly.";
    return err.message;
  }
  if (err instanceof TypeError) {
    // fetch network error (backend down / CORS)
    return "Can't reach the quote engine. Is the backend running?";
  }
  return err instanceof Error ? err.message : "Failed to fetch a quote.";
}

/** Turn a wallet/execution error into a short, human message. */
export function humanizeSwapError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes("user rejected") || lower.includes("user denied") || lower.includes("4001")) {
    return "Transaction rejected in wallet.";
  }
  if (lower.includes("insufficient funds")) return "Insufficient funds for gas + amount.";
  if (lower.includes("deadlineexpired")) return "Quote expired — fetch a fresh quote and retry.";
  if (lower.includes("insufficientoutput")) return "Price moved past slippage — try again.";
  if (lower.includes("targetnotapproved")) return "Router rejected the target (not allowlisted).";
  if (lower.includes("router not configured")) return msg;
  // Fall back to the first line only — full stack traces are noise to users.
  return msg.split("\n")[0].slice(0, 140);
}
