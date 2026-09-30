import type { BridgeRequest, BridgeResponse, QuoteRequest, QuoteResponse } from "@/types/quote";
import { QuoteError } from "@/lib/errors";

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL ?? "http://localhost:8000";

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    // Try to surface FastAPI's {detail} but never dump a raw stack at the user.
    let detail = res.statusText;
    try {
      const json = await res.json();
      if (json?.detail) detail = typeof json.detail === "string" ? json.detail : JSON.stringify(json.detail);
    } catch {
      /* non-JSON body — keep statusText */
    }
    throw new QuoteError(res.status, detail);
  }
  return (await res.json()) as T;
}

export function fetchQuote(req: QuoteRequest): Promise<QuoteResponse> {
  return postJson<QuoteResponse>("/quote", req);
}

export function fetchBridge(req: BridgeRequest): Promise<BridgeResponse> {
  return postJson<BridgeResponse>("/bridge", req);
}
