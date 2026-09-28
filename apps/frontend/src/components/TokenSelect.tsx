// A minimal token picker. Replace COMMON_TOKENS with a real token list / search as needed.
export interface TokenInfo {
  symbol: string;
  address: string;
  decimals: number;
}

export const COMMON_TOKENS: TokenInfo[] = [
  { symbol: "WETH", address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18 },
  { symbol: "USDC", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
  { symbol: "DAI", address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", decimals: 18 },
];

interface Props {
  label: string;
  value: TokenInfo;
  onChange: (t: TokenInfo) => void;
}

export function TokenSelect({ label, value, onChange }: Props) {
  return (
    <label className="field">
      <span>{label}</span>
      <select
        value={value.address}
        onChange={(e) => {
          const t = COMMON_TOKENS.find((x) => x.address === e.target.value);
          if (t) onChange(t);
        }}
      >
        {COMMON_TOKENS.map((t) => (
          <option key={t.address} value={t.address}>
            {t.symbol}
          </option>
        ))}
      </select>
    </label>
  );
}
