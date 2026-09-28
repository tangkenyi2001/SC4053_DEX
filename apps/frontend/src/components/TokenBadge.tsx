import { useState } from "react";
import { cn } from "@/lib/utils";
import { colorFor, logoFor, symbolFor } from "@/lib/tokens";

interface Props {
  address?: string;
  symbol?: string;
  size?: number;
  className?: string;
}

/** Token avatar: real logo when available, colored monogram as a fallback. */
export function TokenBadge({ address, symbol, size = 24, className }: Props) {
  const label = symbol ?? symbolFor(address);
  const logo = logoFor(address);
  const [failed, setFailed] = useState(false);
  const showLogo = logo && !failed;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-white",
        className,
      )}
      style={{
        width: size,
        height: size,
        background: colorFor(address),
        fontSize: size * 0.36,
      }}
      aria-hidden
    >
      {showLogo ? (
        <img
          src={logo}
          alt=""
          width={size}
          height={size}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        label.slice(0, 3)
      )}
    </span>
  );
}
