import { useRef, useState, type ReactNode } from "react";
import { Activity, CarFront, ChevronRight, CircleCheck, CircleHelp, Fuel, Gauge, SlidersHorizontal, TrendingDown, TrendingUp, X } from "lucide-react";
import type { Board } from "../lib/board";
import { recentPriceRange, type PriceRange } from "../lib/dashboard-cycle";
import type { ForecastDays, Preferences } from "../lib/demo-preferences";
import { fuelShort } from "../lib/fuels";
import { money } from "../lib/replay";
import { bestStops, travelCost, type TripPreferences } from "../lib/stop-comparison";
import { chartPrices, todayOutlook } from "../lib/today";
import { CycleDial, TodayOrLater } from "./cycle-dial";
import type { PersonalFuel } from "./personal-fuel";
import type { TrackingMode } from "./refill-card";
import { Brand } from "./station-brand";
import { TripDialog } from "./stations";

type Props = {
  board: Board;
  prefs: Preferences;
  date: string;
  personal: PersonalFuel;
  mode: TrackingMode;
  trip: TripPreferences;
  onTrip: (trip: TripPreferences) => void;
  onDays: (days: ForecastDays) => void;
  openStation: (id?: string) => void;
  openCycle: () => void;
  children: ReactNode;
};
const icons = { logged: CircleCheck, unknown: CircleHelp, due: Gauge, wait: TrendingDown, rise: TrendingUp, steady: Activity };
const coord = (p: number) => [110 - 89 * Math.cos(p * Math.PI), 110 - 89 * Math.sin(p * Math.PI)];
const arcs = [[0, .325, "#9ce9b3"], [.353, .647, "#d8eaaf"], [.675, 1, "#ffbe8b"]] as const;

function Position({ range, pump }: { range: PriceRange | null; pump?: number | null }) {
  if (!range || range.position == null) return <div className="td-pump">
    <Fuel size={48} strokeWidth={1.5}/>
    <strong>{pump == null ? "—" : (pump / 10).toFixed(1) + "¢/L"}</strong>
    {pump == null ? "No pump price" : "Pump price"}
  </div>;
  const [x, y] = coord(range.position);
  const label = range.label === "Below observed low" ? "New low" : range.label === "Above observed high" ? "New high" :
    range.position <= .2 ? "Near low" : range.position >= .8 ? "Near high" : "Mid-range";
  return <svg role="img" aria-label={"Recent pump price position, " + range.label} viewBox="0 0 220 146" className="td-dial">
    {Array.from({ length: 31 }, (_, i) => <line key={i} x1="110" x2="110" y1="36" y2={i % 5 ? 40 : 44}
      transform={"rotate(" + (-90 + 6 * i) + " 110 110)"} stroke="white" strokeOpacity=".5"/>)}
    {arcs.map(([a, b, colour]) => <path key={a} d={"M" + coord(a).join(" ") + " A89 89 0 0 1 " + coord(b).join(" ")}
      stroke={colour} strokeWidth="12" strokeLinecap="round" fill="none"/>)}
    <circle cx={x} cy={y} r="8" fill="#0e513c" stroke="white" strokeWidth="4"/>
    <g textAnchor="middle" fill="white">
      <text x="110" y="90" fontSize="20" fontWeight="760">{label}</text>
      <text x="110" y="108" fontSize="12" opacity=".88">{range.cyclical ? "Cycle position" : "Price position"}</text>
      <text x="21" y="137" fontSize="12">Low</text>
      <text x="199" y="137" fontSize="12">High</text>
    </g>
  </svg>;
}

function Outlook({ board, prefs, date, personal, mode, onDays, openStation }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const now = personal.clock;
  const routine = mode !== "passive" && personal.loaded && !personal.sample && personal.vehicle.grade === board.grade
    ? { cadence: personal.card.cadence, fills: personal.fills } : undefined;
  const summary = todayOutlook(board, prefs, now, routine);
  const Icon = icons[summary.kind];
  const site = board.selected;
  const range = recentPriceRange(board, now);
  const show = () => { dialog.current?.showModal(); dialog.current?.scrollTo(0, 0) };
  return <article className="td-outlook">
    <svg className="td-pattern" aria-hidden viewBox="0 0 610 260" preserveAspectRatio="none">
      {Array.from({ length: 17 }, (_, i) => <path key={i} d={`M${170+i*12} 295 Q${420+i*8} ${200+i*6}, ${388+i*11} ${120+i*7} T 670 ${-110+i*7}`}
        fill="none" stroke="#bfffcf" strokeOpacity=".058"/>)}
    </svg>
    <div className="td-verdict">
      <div className="td-kicker"><Icon size={19}/>{summary.available ? summary.days + "-day outlook" : "Price update"}</div>
      <h2>{summary.title}</h2>
      <p>{summary.message}</p>
      {site?.tenths != null && <span className="td-quote">{site.name} · {(site.tenths / 10).toFixed(1)}¢/L at the pump</span>}
      {site ? <button onClick={show} aria-haspopup="dialog">
        {summary.kind === "logged" ? "View forecast" : summary.available ? "Why this advice?" : "View price details"}<ChevronRight size={16}/>
      </button> : <button onClick={() => openStation()}>Choose a station <ChevronRight size={16}/></button>}
    </div>
    <Position range={range} pump={site?.tenths}/>
    <dialog className="td-detail" ref={dialog} aria-label="Forecast and price details"
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close() }}>
      <div>
        <div className="td-detail-head"><strong>{site?.name} · {fuelShort[board.grade]}</strong>
          <button aria-label="Close forecast" onClick={() => dialog.current?.close()}><X size={20}/></button>
        </div>
        <TodayOrLater board={board} now={now} horizon={null} litres={prefs.litres} cadence={routine?.cadence}
          forecastDays={summary.days} onForecastDays={onDays} unavailable={summary.unavailable}
          summary={summary.kind === "logged" || !summary.available ? undefined : summary}
          unavailableAction={<button className="ft-action ft-find-fuel" onClick={() => openStation()}>Compare stations</button>}/>
        <CycleDial board={board} prefs={prefs} date={date} now={now}/>
      </div>
    </dialog>
  </article>;
}

function Where({ board, prefs, date, openStation, trip, onTrip }: Props) {
  const [editing, setEditing] = useState(false);
  const stops = bestStops(board, prefs, date, trip);
  const base = board.selected?.id;
  const winner = stops.find(s => s.best);
  const label = !winner ? "Compare reported prices nearby." : winner.site.id === base ?
    "Your selected stop wins with your current limits." :
    travelCost(winner, trip) === null ? "Savings are before travel. Add detour costs in Stations." :
    "Savings include the estimated cost of extra fuel.";
  return <article className="td-where td-panel">
    <div className="td-between"><h2>Where to fill</h2>
      <button className="td-link" onClick={() => openStation()}>All stations <ChevronRight size={16}/></button>
    </div>
    <div className="td-rows">
      {stops.map(stop => {
        const { site, price, total, saving, best, discount } = stop;
        const own = site.id === base;
        const amount = saving != null && saving > 0 ? "Save " + money(saving) : null;
        return <button key={site.id} className="td-stop" data-best={best} onClick={() => openStation(site.id)}>
          <Brand site={site}/>
          <span className="td-place">
            <strong>{site.name}</strong>
            <small>{own ? (site.id === prefs.primary ? "Usual stop" : "Selected stop") :
              stop.extraMinutes !== null ? "+" + stop.extraMinutes + " min" : site.km != null ? site.km.toFixed(1) + " km away" : site.suburb}
              {discount > 0 ? " · " + discount.toFixed(1) + "¢ off" : ""}
            </small>
          </span>
          <span className="td-price">
            <strong>{price.toFixed(1)}<small>¢/L</small></strong>
            <small>{money(total)} for {prefs.litres} L</small>
          </span>
          <span className="td-saving">{amount ? <><strong>{amount}</strong><small>{travelCost(stop,trip) === null ? "before travel" : "after fuel"}</small></> :
            own && best ? <strong>Best fit</strong> : own ? "Your price" : saving === null ? "—" : saving === 0 ? "Same cost" : "+" + money(-saving)}</span>
          <ChevronRight size={17} aria-hidden/>
        </button>;
      })}
      {!stops.length && <p>No matching prices nearby. Choose another station or fuel grade.</p>}
    </div>
    <button className="td-basis" onClick={() => setEditing(true)} aria-label={"Edit detour limits. " + label}>
      <CarFront size={16}/><span>{label}</span><SlidersHorizontal size={16}/>
    </button>
    {editing && <TripDialog trip={trip} onTrip={onTrip} minimum={prefs.minimum} close={() => setEditing(false)}/>}
  </article>;
}

const stamp = new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", day: "numeric", month: "short" });
function History({board, openCycle}: Props) {
  const [period, setPeriod] = useState(90);
  const values = chartPrices(board, period);
  const prices = values.flatMap(p => p.price === null ? [] : [p.price]);
  const low = Math.min(...prices), high = Math.max(...prices);
  const x = (i: number) => 6 + i * 281 / (period - 1);
  const y = (v: number) => high === low ? 68 : 117 - (v - low) * 98 / (high - low);
  const groups: { i: number; x: number; y: number }[][] = [];
  values.forEach(({price}, i) => {
    if (price === null) return;
    if (!i || values[i-1].price === null) groups.push([]);
    groups[groups.length - 1].push({ i, x:x(i), y:y(price) });
  });
  const current = board.selected?.tenths;
  return <article className="td-history td-panel">
    <div className="td-between"><h2>Price history</h2>
      <select aria-label="Price history period" value={period} onChange={e => setPeriod(Number(e.target.value))}>
        {[14,30,60,90].map(days => <option key={days} value={days}>{days} days</option>)}
      </select>
    </div>
    <div className="td-station">{board.selected?.name ?? "Select a station"} · {fuelShort[board.grade]}</div>
    {prices.length >= 2 ? <>
      <svg role="img" aria-label={`Pump prices in cents per litre. ${prices.length} days with prices. Low ${low.toFixed(1)}, high ${high.toFixed(1)}.`} viewBox="0 0 336 151">
        <defs><linearGradient id="td-tint" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#23a374" stopOpacity=".23"/><stop offset="1" stopColor="#23a374" stopOpacity="0"/>
        </linearGradient></defs>
        {(low === high ? [low] : [low, (low+high)/2, high]).map(v => <g key={v}>
          <path d={`M6 ${y(v)}H287`} stroke="#dce6e0" strokeDasharray="4 3"/>
          <text x="335" y={y(v)+4} textAnchor="end">{v.toFixed(1)}¢</text>
        </g>)}
        {groups.map(group => {
          const start = group[0], end = group[group.length-1];
          const line = "M" + group.map(p => p.x + " " + p.y).join(" L");
          return <g key={start.i}>
            <path d={line + ` L${end.x} 127 H${start.x} Z`} fill="url(#td-tint)"/>
            <path d={line} fill="none" stroke="#087456" strokeLinejoin="round" strokeWidth="2.6"/>
            {(group.length === 1 || end.i === period-1) && <circle cx={end.x} cy={end.y} r="4.5" stroke="white" strokeWidth="1.5" fill="#087456"/>}
          </g>;
        })}
        {[0, Math.floor(period/2), period-1].map(i => <text key={i} x={x(i)} y="146" textAnchor={i === 0 ? "start" : i === period-1 ? "end" : "middle"}>
          {i === period-1 ? "Today" : stamp.format(values[i].day * 86400000)}
        </text>)}
      </svg>
      <p>{prices.length} of {period} days reported{current != null ? " · Now " + (current/10).toFixed(1) + "¢/L" : ""}</p>
    </> : <p>More daily prices are needed to show a trend.</p>}
    <button className="td-link" onClick={openCycle}>View full price cycle <ChevronRight size={16}/></button>
  </article>;
}

export function Today(props: Props) {
  return <div className="td-grid">
    <Outlook {...props}/>
    <Where {...props}/>
    {props.children}
    <History {...props}/>
  </div>;
}
