import type { ReactNode } from "react";
import type { Recommendation } from "../lib/personal-timing";
import type { Cadence } from "../lib/fuel-card";
import { personalOutlook, type PersonalOutlook } from "../lib/personal-outlook";
import { ADAPTIVE_MODEL, type LiveVerdict } from "../lib/live-forecast";
import type { Board } from "../lib/board";
import { isModelGrade } from "../lib/fuels";
import { fillQuote, FORECAST_PERIODS, normalizeForecastDays, type ForecastDays, type Preferences } from "../lib/demo-preferences";
import { recentPriceRange, fillOutlook, probabilityLabel, SAVING_THRESHOLD_CPL, RISE_THRESHOLD_CPL } from "../lib/dashboard-cycle";
import { money } from "../lib/replay";
import { CalendarClock, ChevronDown, Clock, Eye, Fuel, Gauge, TrendingDown, TrendingUp } from "lucide-react";

const cents = (tenths: number) => (tenths / 10).toFixed(1);
const arc = "M 23 137 A 127 127 0 0 1 277 137";

/** The gauge is historical; it never determines the buy/wait verdict. */
export function CycleDial({ board, prefs, date, now }: { board: Board; prefs?: Preferences; date?: string; now?: number }) {
  const site = board.selected, range = recentPriceRange(board,now);
  const cyclical = range?.cyclical ?? (isModelGrade(board.grade) && !!board.timing);
  const current = site?.tenths;
  // Only the headline price reflects an eligible user discount. The historical
  // range and model still use undiscounted pump prices, including with a lock.
  const deal = site && prefs && date && prefs.grade === board.grade ? fillQuote(site,prefs,date) : null;
  const discount = deal?.offer && deal.discount > 0 ? deal : null;
  const displayed = current == null ? null : discount ? discount.price.toFixed(1) : cents(current);
  const p = range?.position;
  const theta = p == null ? null : Math.PI * (1 - p);
  const label = range?.label ?? "Price history unavailable";
  const dateLabel=(d:number)=>new Intl.DateTimeFormat("en-AU",{day:"numeric",month:"short",timeZone:"UTC"}).format(d*86_400_000);
  const outside=range?.label==="Below observed low"?"below":range?.label==="Above observed high"?"above":null;
  const reference=range?.liveWindow?"observed":"recent";
  const gap=range&&current!=null?(outside==="above"?current-range.high:Math.abs(range.gap)):0;
  return (
    <section className="ft-card ft-dial-card" aria-label={cyclical ? "Cycle position" : "Recent price position"}>
      <div className="ft-dial-head">
        <div>
          <h2>{cyclical ? "Cycle position" : "Price position"}</h2>
          <p>{range?.liveWindow ? <>{range.observed} observed closes · {dateLabel(range.liveWindow.first)}–{dateLabel(range.liveWindow.last)}</> : range ? (discount ? "Pump prices · " : "Last ") + range.days + " days" : "Recent prices"}</p>
        </div>
        <div className="ft-dial-price-block">
          <div className="ft-dial-price" aria-label={displayed != null ? displayed + " cents per litre, " + (board.source === "demo" ? "simulated " : "reported ") + (discount ? "price with " + discount.offer : "pump price") : "Pump price unavailable"}>
            {displayed == null ? "—" : <>{displayed}<span>¢</span><small>/L</small></>}
          </div>
          {site&&<p className="ft-dial-station">{site.name}</p>}{board.source === "qld" && site?.reportedAt && <p className="ft-dial-station">Reported {new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Brisbane",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(site.reportedAt)} AEST</p>}
          {discount && <p className="ft-dial-discount">With {discount.offer}</p>}
        </div>
      </div>
      {range ? (
        <>
          <div className="ft-dial-face" role="img" aria-label={
            (p === null ? "Stable pump price" : label + ", " + cents(gap) + " cents per litre " + (outside==="below"?"below": "above") + " the " + reference + " " +(outside==="above"?"high":"low")) +
            ". Observed pump low: " + cents(range.low) + " cents; observed pump high: " + cents(range.high) + " cents."}>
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
              <span>{p === null ? "No change in observed prices" : <><b>{cents(gap)}¢</b> {outside==="below"?"below":"above"} {discount?"pump":reference} {outside==="above"?"high":"low"}</>}</span>
            </div>
          </div>
          <div className="ft-dial-limits">
            <div><span>{discount ? "Pump low" : range.liveWindow?"Observed low":"Recent low"}</span><strong>{cents(range.low)}¢</strong></div>
            <div><span>{discount ? "Pump high" : range.liveWindow?"Observed high":"Recent high"}</span><strong>{cents(range.high)}¢</strong></div>
          </div>
          {range.liveWindow&&<p className="ft-dial-foot">{range.liveWindow.missing>0?`${range.liveWindow.missing} missing days through yesterday. `:""}Current pump quote compared with recorded closes only.</p>}
        </>
      ) : (
        <p className="ft-dial-unavailable">{current == null ? "No current price to compare." : "Not enough matching price history to locate this price in its recent range."}</p>
      )}
    </section>
  );
}

const marketSignals = [
  { action: "FILL UP", label: "Fill up", Icon: Fuel },
  { action: "WATCH", label: "Watch", Icon: Eye },
  { action: "WAIT", label: "Wait", Icon: Clock },
] as const;

function ForecastSignals({ verdict, personalized }: { verdict: LiveVerdict; personalized?: PersonalOutlook|null }) {
  const signal=personalized?.verdict??verdict;
  const title = verdict === "FILL UP" ? "Consider filling up sooner" : verdict === "WAIT" ? "Cheaper fuel may be ahead" : "Keep watching prices";
  const message = verdict === "FILL UP" ? "There is a risk of paying more if you put off filling up."
    : verdict === "WAIT" ? "Lower prices are possible. Only wait if you have enough fuel."
    : "There is no clear advantage to waiting for cheaper petrol.";
  return <div className="ft-forecast-result" aria-live="polite">
    <div className="ft-forecast-signals" aria-hidden="true">
      {marketSignals.map(({ action, label, Icon }) => <div key={action} className="ft-forecast-signal" data-action={action} data-active={action === signal}>
        <Icon size={23}/><span>{label}</span>
      </div>)}
    </div>
    <strong>{personalized?.title??title}</strong>
    <p>{personalized?.message??message}</p>
    {personalized && <div className="ft-forecast-refill">
      <CalendarClock size={17} aria-hidden="true"/><span>Estimated next refill</span><strong>{personalized.refillLabel}</strong>
    </div>}
    <p className="ft-forecast-note">{personalized?"Refill routine is an estimate, not your fuel level.":"Price outlook only. Your fuel range comes first."}</p>
  </div>;
}

/** Live advice automatically incorporates the vehicle's estimated refill
 * routine; simulated timing sessions retain their original explicit checks. */
export function TodayOrLater({ board, now, horizon, litres, recommendation, rangeControl, sample, unavailable, unavailableAction, forecastDays, onForecastDays, cadence }: {
  board: Board; now: number; horizon: number | null; litres: number;
  recommendation?: Recommendation; rangeControl?: ReactNode; sample?: boolean;
  unavailable?: string; unavailableAction?: ReactNode;
  forecastDays?: ForecastDays; onForecastDays?: (days: ForecastDays) => void;
  cadence?: Cadence;
}) {
  const live=board.source==="qld", prediction=board.livePrediction;
  const selectedDays = normalizeForecastDays(forecastDays);
  const outlook = fillOutlook(board, now, live ? selectedDays : horizon, litres);
  if (!outlook && !unavailable && !rangeControl && !recommendation) return null;
  const adaptive=prediction?.model===ADAPTIVE_MODEL, learning=board.learning;
  const time = outlook ? (live ? (outlook.horizon===1?"daily close":outlook.horizon+" daily closes") : (outlook.horizon === 1 ? "24 hours" : outlook.horizon + " days")) : null;
  const action = recommendation?.action;
  const title = action === "FILL UP" ? "Fill up" : action === "WAIT" ? "Worth waiting" : action === "WATCH" ? "Watch prices" : action === "CHECK RANGE" ? "Check your fuel range" : null;
  const VerdictIcon = action === "FILL UP" ? Fuel : action === "WAIT" ? Clock : action === "WATCH" ? Eye : Gauge;
  const marketVerdict=outlook&&prediction?.decisions[outlook.horizon-1];
  const personalized=live&&outlook&&prediction&&!recommendation?personalOutlook(cadence,now,selectedDays,prediction.decisions):null;
  const reviewAt = action === "WAIT" ? recommendation?.nextReviewAt : null;
  const reviewLabel = reviewAt && (live
    ? new Intl.DateTimeFormat("en-AU", {timeZone:"Australia/Brisbane",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(new Date(reviewAt)) + " AEST"
    : "Next simulated update");
  const informational = live || horizon === null || horizon === 0;
  const personalFirst = !live || action === "FILL UP";
  const personalBlock = (recommendation && <div aria-live="polite">
        {live && <p className="ft-personal-timing-label">Personal timing</p>}
        <div className="ft-outlook-recommendation" data-action={action}>
          <div className="ft-outlook-verdict-heading">
            <span className="ft-outlook-verdict-icon"><VerdictIcon size={23} aria-hidden="true"/></span>
            <strong>{title}</strong>
          </div>
          <p>{recommendation.message}</p>
        </div>
      </div>);
  const probabilityPanels = outlook && <>
        <p className="ft-outlook-context">{live?`Estimates for the next ${time}, compared with the current reported pump price.`:"Compared with today’s pump price."}{informational && " Informational only."}</p>
        <div className="ft-outlook-panels">
          <div className="ft-outlook-panel" data-tone="saving">
            <div className="ft-outlook-stat"><strong className="ft-outlook-probability">{probabilityLabel(outlook.saving)}</strong><TrendingDown size={20} aria-hidden="true"/></div>
            <span className="ft-outlook-label">{live?"Est. chance of saving":"Chance of saving"}</span>
            <strong className="ft-outlook-amount">{money(outlook.minimumSavingCents / 100)}<span> or more</span></strong>
          </div>
          <div className="ft-outlook-panel" data-tone="rise">
            <div className="ft-outlook-stat"><strong className="ft-outlook-probability">{probabilityLabel(outlook.rise)}</strong><TrendingUp size={20} aria-hidden="true"/></div>
            <span className="ft-outlook-label">{live?"Est. chance of paying extra":"Chance of paying extra"}</span>
            <strong className="ft-outlook-amount">{money(outlook.minimumExtraCostCents / 100)}<span> or more</span></strong>
          </div>
        </div>
        <p className="ft-outlook-fill">Based on your usual {outlook.litres} L fill · Before discounts</p>
        <p className="ft-outlook-event-note">Both price events can occur within this period.</p>
  </>;
  return (
    <section className="ft-card ft-dial-outlook" aria-label={live?"Fuel outlook":"Today or later?"}>
      <div className="ft-outlook-head"><h2>{live?"Fuel outlook":"Today or later?"}</h2>{outlook && !live && <span>Next {time}</span>}</div>
      {personalFirst && personalBlock}
      {outlook ? live && marketVerdict ? <>
        {onForecastDays && <div className="ft-forecast-period" role="group" aria-label="Forecast period">
          {FORECAST_PERIODS.map(day => <button key={day} type="button" aria-pressed={day===selectedDays} onClick={() => onForecastDays(day)}>{day} {day===1?"day":"days"}</button>)}
        </div>}
        <ForecastSignals verdict={marketVerdict} personalized={personalized}/>
      </> : probabilityPanels : (
        <div className="ft-outlook-unavailable">
          <p>{unavailable ?? "No price forecast available right now."}</p>
          {unavailableAction}
        </div>
      )}
      {!personalFirst && personalBlock}
      {(reviewLabel || recommendation || rangeControl) && <div className="ft-outlook-timing">
        {reviewLabel && <div className="ft-outlook-review">
          <Clock size={17} aria-hidden="true"/>
          <span>{live ? "Recheck by" : "Recheck at"}</span>
          <strong>{live && reviewAt ? <time dateTime={reviewAt}>{reviewLabel}</time> : reviewLabel}</strong>
        </div>}
        {live && recommendation?.deadlineAt && action!=="CHECK RANGE" && <div className="ft-outlook-review">
          <Gauge size={17} aria-hidden="true"/><span>Waiting limit</span><strong><time dateTime={recommendation.deadlineAt}>{new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Brisbane",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(new Date(recommendation.deadlineAt))} AEST</time></strong>
        </div>}
        {rangeControl}
        {sample && <p className="ft-range-note">Sample routine · Your own visits are unchanged.</p>}
      </div>}
      {outlook && <details className="ft-dial-details">
        <summary>{live?"Prediction details":"How it's calculated · simulated estimates"} <ChevronDown size={15}/></summary>
        {live && probabilityPanels}
        {personalized && <p>{personalized.source==="recorded"?"Your estimated refill is based on your recent recorded fuel-up intervals.":personalized.source==="starting"?"Your estimated refill uses your Settings preference and last recorded fuel-up.":"Your estimated refill combines your Settings preference with recent fuel-up intervals."} {personalized.evaluationDays===null?"Your usual refill time is approaching or has passed.":personalized.evaluationDays<selectedDays?"The personal recommendation checks the next "+personalized.evaluationDays+" "+(personalized.evaluationDays===1?"daily close":"daily closes")+", up to your estimated refill; the price figures above cover your selected period.":"The personal recommendation considers the price outlook within the selected period."} It does not establish a safe time to wait.</p>}
        {live && prediction ? <>
          {adaptive?<p>The adaptive model combines the historical archive with newly matured live station outcomes and market conditions. Trained through {prediction.learning?.trainingThrough}; {prediction.learning?.validationDays} scored live validation days. {prediction.matchedSites} matching live Brisbane stations.</p>:<p>FuelTiming compares today’s price and Brisbane market conditions with {prediction.samples} comparable historical station-days across {prediction.weeks} weeks and blends the results with the station’s broader historical outcomes. Archive through {prediction.archiveThrough}; {prediction.matchedSites} matching live Brisbane stations.</p>}
          {learning&&<p>Automatic learning: {learning.mode==='validated'?(adaptive?'Validated adaptive model active':'Validated for this grade; this station is still using the historical model.'):learning.mode==='held'?'Candidate held back by validation.':'Collecting completed live outcomes.'} {learning.trainingThrough?'Training data through '+learning.trainingThrough+'. ':''}{learning.trainingDays} completed training windows; {learning.validationDays} scored validation days (at least 21 required).</p>}
          <p>Estimates cover a drop of {SAVING_THRESHOLD_CPL}¢/L or more or rise of {RISE_THRESHOLD_CPL}¢/L or more at any of the next daily closes. Both can occur. Amounts use your displayed fill size before discounts. Live prices are intraday observations; historical estimates are based on daily closes, not precise hour-by-hour forecasts.</p>
          <p>The gap between the archive and live observations is not filled with invented prices. {adaptive?"The adaptive candidate passed a forward-looking live validation gate against a frozen historical benchmark, but future accuracy is not guaranteed.":"These estimates have been checked against historical data; this forecast is still provisional."} Do not rely on them to delay filling when fuel is needed.</p>
        </> : <>
        <p>Phase 6 estimates the chance of a drop of {SAVING_THRESHOLD_CPL}¢/L or more, or a rise of {RISE_THRESHOLD_CPL}¢/L or more, at this station within the displayed period. The amounts use the displayed fill size and compare pump prices before discounts; these are minimum price changes, not predicted or guaranteed savings. Both events could occur within the same period.</p>
        <p>{horizon===null||horizon===0?"The 24-hour outlook is informational only. ":""}The displayed period is a daily-close forecast, not a countdown of safe fuel range. Your waiting limit and next price check are enforced separately; the probabilities alone do not advise you to wait. {outlook.consistentlyCheap ? "Station meets the consistently-cheap cohort rule; continued waiting uses the Phase 4 rule." : "This station is outside the consistently-cheap cohort, so its timing decision uses the Phase 4 rule."} Prices and forecasts are simulated, not live advice.</p>
        </>}
      </details>}
    </section>
  );
}
