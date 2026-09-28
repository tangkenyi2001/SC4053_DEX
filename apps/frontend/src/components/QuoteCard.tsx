import type { QuoteResponse } from "../types/quote";
import { formatAmount, formatBps } from "../lib/format";

interface Props {
  quote: QuoteResponse;
  tokenOutSymbol: string;
  tokenOutDecimals: number;
}

/** Quote transparency: winning provider, output, price impact, gas, and all candidates. */
export function QuoteCard({ quote, tokenOutSymbol, tokenOutDecimals }: Props) {
  const w = quote.winner;
  return (
    <div className="quote-card">
      <div className="quote-header">
        <span className="badge">Best: {w.provider}</span>
        <span className="out">
          {formatAmount(quote.expected_output, tokenOutDecimals)} {tokenOutSymbol}
        </span>
      </div>

      <dl className="quote-meta">
        <div>
          <dt>Min received</dt>
          <dd>
            {formatAmount(quote.minimum_output, tokenOutDecimals)} {tokenOutSymbol}
          </dd>
        </div>
        <div>
          <dt>Price impact</dt>
          <dd>{formatBps(w.price_impact_bps)}</dd>
        </div>
        <div>
          <dt>Est. gas</dt>
          <dd>{w.gas_estimate.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Net output</dt>
          <dd>
            {formatAmount(w.net_output, tokenOutDecimals)} {tokenOutSymbol}
          </dd>
        </div>
      </dl>

      {quote.candidates.length > 1 && (
        <details className="candidates">
          <summary>All routes ({quote.candidates.length})</summary>
          <ul>
            {quote.candidates.map((c) => (
              <li key={c.provider}>
                <span>{c.provider}</span>
                <span>
                  net {formatAmount(c.net_output, tokenOutDecimals)} {tokenOutSymbol}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
