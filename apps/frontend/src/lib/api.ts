import type { QuoteRequest, QuoteResponse } from "@/types/quote";
import { QuoteError } from "@/lib/errors";

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL ?? "http://localhost:8000";

export async function fetchQuote(req: QuoteRequest): Promise<QuoteResponse> {
  const res = await fetch(`${BACKEND_URL}/quote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    // Try to surface FastAPI's {detail} but never dump a raw stack at the user.
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* non-JSON body — keep statusText */
    }
    throw new QuoteError(res.status, detail);
  }
  return (await res.json()) as QuoteResponse;
}
