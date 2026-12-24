import { useState } from "react";
import { Fuel } from "lucide-react";
import type { PriceRow } from "../lib/board";
import { brandLogo, stationInitials } from "../lib/station-cards";

export function Brand({
  site,
  rank,
  pin = false,
}: {
  site: Pick<PriceRow, "name" | "brand"> & { suburb?: string };
  rank?: number;
  pin?: boolean;
}) {
  const src = brandLogo(site);
  const [failed, setFailed] = useState<string>();
  return (
    <span className={pin ? "st-pin-logo" : "st-logo"} aria-hidden>
      {!src ? (
        <span className="st-initials">{stationInitials(site)}</span>
      ) : failed !== src ? (
        <img
          src={src}
          draggable={false}
          alt=""
          width={36}
          height={36}
          onError={() => setFailed(src)}
        />
      ) : (
        <Fuel size={pin ? 16 : 22} />
      )}
      {rank && <b>{rank}</b>}
    </span>
  );
}
