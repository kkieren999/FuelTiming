import type { Board } from "../lib/board";
import { isModelGrade } from "../lib/fuels";
import { recentPriceRange, priceRadar, probabilityLabel } from "../lib/dashboard-cycle";
import { ChevronDown } from "lucide-react";

const cents = (tenths: number) => (tenths / 10).toFixed(1);
const arc = "M 23 137 A 127 127 0 0 1 277 137";

/** The gauge is historical; it never determines the buy/wait verdict. */
export function CycleDial({ board }: { board: Board }) {
  const site = board.selected, range = recentPriceRange(board);
  const cyclical = range?.cyclical ?? (isModelGrade(board.grade) && !!board.timing);
  const current = site?.tenths;
  const p = range?.position;
  const theta = p == null ? null : Math.PI * (1 - p);
  const label = range?.label ?? "Price history unavailable";
  return (
    <section className="ft-card ft-dial-card" aria-label={cyclical ? "Cycle position" : "Recent price position"}>
      <div className="ft-dial-head">
        <div>
          <h2>{cyclical ? "Cycle position" : "Price position"}</h2>
          <p>{range ? "Last " + range.days + " days" : "Recent prices"}</p>
        </div>
        <div className="ft-dial-price-block">
          <div className="ft-dial-price" aria-label={current != null ? cents(current) + " cents per litre, simulated pump price" : "Pump price unavailable"}>
            {current == null ? "—" : <>{cents(current)}<span>¢</span><small>/L</small></>}
          </div>
          {site&&<p className="ft-dial-station">{site.name}</p>}
        </div>
      </div>
      {range ? (
        <>
          <div className="ft-dial-face" role="img" aria-label={
            (p === null ? "Stable price" : label + ", " + cents(range.gap) + " cents per litre above the recent low") +
            ". Recent low: " + cents(range.low) + " cents; recent high: " + cents(range.high) + " cents."}>
            <svg viewBox="0 0 300 152" aria-hidden="true">
              <g fill="none" strokeWidth="14" strokeLinecap="round">
                <path d={arc} stroke="#e4ece6" />
                {theta !== null && <>
                  <path d={arc} pathLength={100} stroke="#54a77a" strokeDasharray="30 70" />
                  <path d={arc} pathLength={100} stroke="#c2d3a6" strokeDasharray="28 72" strokeDashoffset="-36" />
                  <path d={arc} pathLength={100} stroke="#e2ab7c" strokeDasharray="28 72" strokeDashoffset="-72" />
                </>}
              </g>
              {theta !== null && <circle cx={150 + 127 * Math.cos(theta)} cy={137 - 127 * Math.sin(theta)} r="10" fill="#07543f" stroke="#fff" strokeWidth="3" />}
            </svg>
            <div className="ft-dial-center" aria-hidden="true">
              <strong>{label}</strong>
              <span>{p === null ? "No change in observed prices" : <><b>{cents(range.gap)}¢</b> above recent low</>}</span>
            </div>
          </div>
          <div className="ft-dial-limits">
            <div><span>Recent low</span><strong>{cents(range.low)}¢</strong></div>
            <div><span>Recent high</span><strong>{cents(range.high)}¢</strong></div>
          </div>
        </>
      ) : (
        <p className="ft-dial-unavailable">{current == null ? "No current price to compare." : "Not enough matching price history to locate this price in its recent range."}</p>
      )}
    </section>
  );
}

/** Price-event probabilities, separate from the Phase 6/7 buy-wait policy. */
export function Phase6Outlook({ board, now, horizon }: { board: Board; now: number; horizon: number | null }) {
  const radar = priceRadar(board, now, horizon);
  if (!radar) return null;
  const time = radar.horizon === 1 ? "24 hours" : radar.horizon + " days";
  return (
    <section className="ft-card ft-dial-outlook" aria-label="Phase 6 price outlook">
      <div className="ft-outlook-head"><h2>Price outlook</h2><span>Next {time}</span></div>
      <div className="ft-outlook-row"><span>10¢/L or more rise risk</span><strong>{probabilityLabel(radar.rise)}</strong></div>
      <div className="ft-outlook-row"><span>3¢/L or more saving chance</span><strong>{probabilityLabel(radar.saving)}</strong></div>
      <details className="ft-dial-details">
        <summary>Phase 6 · simulated estimates <ChevronDown size={15}/></summary>
        <p>These are modelled chances of a price rise or drop at your selected station within the labelled horizon, not guaranteed savings or live probabilities. {radar.consistentlyCheap ? "Station meets the consistently-cheap cohort rule; continued waiting uses the Phase 4 rule." : "This station is outside the consistently-cheap cohort, so its timing decision uses the Phase 4 rule."}</p>
      </details>
    </section>
  );
}
