interface Props {
  label: string;
  value: string;
  onChange: (v: string) => void;
}

export function AmountInput({ label, value, onChange }: Props) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        placeholder="0.0"
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "" || /^\d*\.?\d*$/.test(v)) onChange(v);
        }}
      />
    </label>
  );
}
