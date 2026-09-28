interface Props {
  slippageBps: number;
  deadlineSeconds: number;
  onSlippageChange: (bps: number) => void;
  onDeadlineChange: (seconds: number) => void;
}

export function SlippageDeadline({
  slippageBps,
  deadlineSeconds,
  onSlippageChange,
  onDeadlineChange,
}: Props) {
  return (
    <div className="settings">
      <label className="field">
        <span>Slippage (%)</span>
        <input
          type="number"
          min={0}
          max={50}
          step={0.1}
          value={slippageBps / 100}
          onChange={(e) => onSlippageChange(Math.round(Number(e.target.value) * 100))}
        />
      </label>
      <label className="field">
        <span>Deadline (min)</span>
        <input
          type="number"
          min={1}
          value={Math.round(deadlineSeconds / 60)}
          onChange={(e) => onDeadlineChange(Number(e.target.value) * 60)}
        />
      </label>
    </div>
  );
}
