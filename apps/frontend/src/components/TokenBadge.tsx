import { useState } from "react";
import { cn } from "@/lib/utils";
import { colorFor, logoFor, symbolFor } from "@/lib/tokens";

interface Props {
  address?: string;
  symbol?: string;
  /** Explicit logo (e.g. from a TokenInfo's logoURI, incl. the LI.FI wide list). Preferred over the
   *  curated-registry lookup so any listed token shows its real icon, not just a monogram. */
  logoURI?: string;
  size?: number;
  className?: string;
}

/** Token avatar: real logo when available, colored monogram as a fallback. */
export function TokenBadge({ address, symbol, logoURI, size = 24, className }: Props) {
  const label = symbol ?? symbolFor(address);
  const logo = logoURI ?? logoFor(address);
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
