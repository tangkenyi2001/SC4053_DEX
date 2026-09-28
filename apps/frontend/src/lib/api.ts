import type { QuoteRequest, QuoteResponse } from "../types/quote";

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL ?? "http://localhost:8000";

export async function fetchQuote(req: QuoteRequest): Promise<QuoteResponse> {
  const res = await fetch(`${BACKEND_URL}/quote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Quote failed (${res.status}): ${detail}`);
  }
  return (await res.json()) as QuoteResponse;
}
