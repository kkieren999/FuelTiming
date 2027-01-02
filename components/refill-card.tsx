import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Bell, BellRing, CarFront, Check, ChevronDown, ChevronRight, CircleCheck,
  Fuel as FuelIcon, NotebookPen, PencilLine, Plus, X, Zap,
} from "lucide-react";
import type { Board, PriceRow } from "../lib/board";
import { brisbaneDate } from "../lib/dashboard-personal";
import { fillPerformance } from "../lib/fuel-intelligence";
import { fuelShort, isFuel, type Fuel } from "../lib/fuels";
import { displayVehicle } from "../lib/vehicle-garage";
import { vehicleConsumption } from "../lib/vehicle-intelligence";
import { FuelCard, type FuelCardControls, type PersonalFuel } from "./personal-fuel";
import { Brand } from "./station-brand";
import "./refill-card.css";

export type TrackingMode = "passive" | "quick" | "full";
type Props = {
  personal: PersonalFuel;
  board: Board | null;
  grade: Fuel;
  favourite: string | null;
  usualLitres: number;
  onUseLitres: (n: number) => void;
  mode: TrackingMode;
  onMode: (mode: TrackingMode) => void;
  openSettings: () => void;
  openHistory: () => void;
  openAlerts: () => void;
  logStation?: string | null;
  onLogOpened?: () => void;
};

const modes = {
  passive: { name: "Passive", Icon: BellRing, detail: "Follow prices and choose alerts without logging visits." },
  quick: { name: "Semi-automatic", Icon: Zap, detail: "Tap once after filling up to learn your refill routine." },
  full: { name: "Detailed", Icon: NotebookPen, detail: "Add litres, price and odometer readings to track costs and consumption." },
};
const timeZone = "Australia/Brisbane";
const stampDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone });
const receiptDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone });
const dollars = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" });

function ModePicker({mode, onMode}: Pick<Props, "mode" | "onMode">) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { name, Icon } = modes[mode];
  return <>
    <button type="button" className="refill-mode" aria-haspopup="dialog"
      aria-label={"Tracking mode, " + name} onClick={() => dialog.current?.showModal()}>
      <Icon size={15}/>{name}<ChevronDown size={14}/>
    </button>
    <dialog ref={dialog} className="refill-picker" aria-labelledby={heading}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div className="refill-choices">
        <div className="refill-between">
          <h2 id={heading}>How should FuelTiming help?</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><X size={21}/></button>
        </div>
        <p>Change this anytime. Your past visits stay in My Fuel.</p>
        {(Object.keys(modes) as TrackingMode[]).map(key => {
          const choice = modes[key];
          return <button type="button" key={key} className="refill-option" aria-pressed={key === mode}
            onClick={() => { dialog.current?.close(); onMode(key); }}>
            <choice.Icon size={22}/>
            <span><strong>{choice.name}</strong><small>{choice.detail}</small></span>
            {key === mode && <Check size={19}/>}
          </button>;
        })}
      </div>
    </dialog>
  </>;
}

function dates(personal: PersonalFuel) {
  const { lastFillAt, medianDays, consistency } = personal.card.cadence;
  if (!lastFillAt) return { last: "No visits", next: "Learning", today: false };
  const lastMs = Date.parse(lastFillAt);
  const ago = (Date.parse(brisbaneDate(personal.clock)) - Date.parse(brisbaneDate(lastMs))) / 86_400_000;
  const last = ago === 0 ? "Today" : ago === 1 ? "Yesterday" : ago < 30 ? ago + " days ago" : receiptDate.format(lastMs);
  let next = "Learning";
  if (consistency === "variable") next = "Varies";
  else if (medianDays !== null) {
    const elapsed = (personal.clock - lastMs) / 86_400_000;
    const days = Math.ceil(medianDays - elapsed);
    next = elapsed > medianDays + Math.max(7, medianDays) ? "Unknown" :
      days <= 0 ? "Around now" : days === 1 ? "Within a day" : "In ~" + days + " days";
  }
  return { last, next, today: ago === 0 };
}

type ViewProps = { props: Props; controls: FuelCardControls };
function Summary({props, controls}: ViewProps) {
  const { personal, mode, onMode, openHistory, openAlerts } = props;
  const [undo, setUndo] = useState<{id:string; label:string} | null>(null);
  const [error, setError] = useState("");
  const { last, next, today } = dates(personal);
  const recent = controls.months.current.fills.slice(0, 3);
  const current = today ? recent[0] : undefined;
  const detailed = mode === "full";
  function log() {
    if (current) return controls.openEdit(current);
    if (detailed) return controls.openLog();
    try {
      setError("");
      const station = props.board?.grade === personal.vehicle.grade ? props.board.selected : null;
      const id = personal.addVisit(station);
      setUndo({id, label: station?.name ?? displayVehicle(personal.vehicle)});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this visit.");
    }
  }
  return <article className="refill-card" aria-label="My Fuel Card">
    <div className="refill-between">
      <h2>{personal.sample ? "Sample Fuel Card" : "My Fuel Card"}</h2>
      <ModePicker mode={mode} onMode={onMode}/>
    </div>
    {mode === "passive" ? <>
      <div className="refill-passive">
        <BellRing size={25}/>
        <div><strong>Price alerts only</strong><p>Check prices or set a price alert. No fill history needed.</p></div>
      </div>
      <button type="button" className="refill-primary" onClick={openAlerts}><Bell size={18}/>Manage alerts</button>
    </> : <>
      <div className="refill-stamps">
        {recent.reverse().map(fill =>
          <button type="button" key={fill.id} className="refill-stamp" aria-label={"View fuel-up on " + receiptDate.format(Date.parse(fill.at))}
            onClick={() => controls.openEdit(fill)}>
            <span><FuelIcon size={19}/></span>{stampDate.format(Date.parse(fill.at))}
          </button>)}
        {!current && <button type="button" className="refill-stamp refill-add" disabled={!personal.loaded}
          onClick={log} aria-label="Log fuel-up"><span><Plus size={19}/></span>Log fill</button>}
        <button type="button" className="refill-link" onClick={openHistory}>History <ChevronRight size={15}/></button>
      </div>
      <div className="refill-stats" aria-live="polite">
        <div>Last fill<b>{last}</b></div>
        <div>Estimated next fill<b>{next}</b></div>
      </div>
      <button type="button" disabled={!personal.loaded} className={"refill-primary" + (current ? " refill-soft" : "")} onClick={log}>
        {current ? <><CircleCheck size={18}/>View today’s fill</> :
          detailed ? <><NotebookPen size={18}/>Log a detailed fill</> : <><FuelIcon size={18}/>I’ve filled up</>}
      </button>
      {undo && current?.id === undo.id && current.litres === undefined && current.paidCpl === undefined &&
        current.fullTank === undefined && current.odometerKm === undefined && <div className="refill-feedback" role="status">
        Visit logged · {undo.label}
        <button type="button" className="refill-link" onClick={() => { personal.remove(undo.id); setUndo(null); }}>Undo</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </>}
    {personal.storageFailed && <p role="alert">Browser storage is blocked. Visits are saved for this session only.</p>}
  </article>;
}

function Vehicle({props}: {props: Props}) {
  const {personal, mode, usualLitres, openSettings} = props;
  const {vehicle, fills, clock, card} = personal;
  const {medianDays, consistency, source} = card.cadence;
  const {rate} = vehicleConsumption(fills, vehicle, clock);
  const active = personal.garage.vehicles.filter(v => !v.archived);
  const interval = medianDays === null ? null : Math.max(1, Math.round(medianDays));
  return <article className="refill-panel">
    <div className="refill-between">
      <h2>Your vehicle</h2>
      <button type="button" className="refill-link" onClick={openSettings}><PencilLine size={16}/> Edit</button>
    </div>
    <div className="refill-vehicle">
      <span><CarFront size={26}/></span>
      <div>
        {active.length > 1 && !personal.sample ?
          <select aria-label="Active vehicle" value={personal.vehicleId}
            onChange={e => personal.onSelectVehicle(e.currentTarget.value)}>
            {active.map(v => <option value={v.id} key={v.id}>{displayVehicle(v)}</option>)}
          </select> : <h3>{displayVehicle(vehicle)}</h3>}
        <p>{fuelShort[vehicle.grade]} · {usualLitres} L usual fill{rate !== null && " · " + rate.toFixed(1) + " L/100 km"}</p>
      </div>
    </div>
    <p>{mode === "passive" ? "Routine estimates are paused. Your previous visits stay here." :
      consistency === "variable" ? "Your refill intervals vary. Check your gauge before waiting." :
      interval === null ? "After five visits, your refill history can help estimate your routine." :
      (interval === 1 ? "Usually daily" : "Usually every " + interval + " days") + " · " +
        (source === "starting" ? "Based on your preference." : source === "blending" ?
          "Based on your preference and recent visits." : "Based on recent visits.") + " Check your gauge before waiting."}</p>
  </article>;
}

function Records({props: {personal, board, mode}, controls}: ViewProps) {
  const {monthly, months, openEdit, openLog, openPerformance} = controls;
  const stations = useMemo(() => {
    const index = new Map<string, PriceRow>();
    for (const row of board?.sites ?? board?.rows ?? []) index.set(row.id, row);
    if (board?.selected) index.set(board.selected.id, board.selected);
    return index;
  }, [board]);
  const month = months.current.label.split(" ")[0];
  return <article className="refill-panel refill-records">
    <div className="refill-between">
      <h2>Fill history</h2>
      {mode !== "passive" && <button type="button" className="refill-link" onClick={openLog} disabled={!personal.loaded}><Plus size={17}/>Add fill</button>}
    </div>
    <div className="refill-stats">
      <div>{personal.loaded ? month : "Monthly"} visits<b>{monthly.stamps}</b></div>
      <div>Recorded spend<b>{monthly.spendCents === null ? "—" : dollars.format(monthly.spendCents / 100)}</b></div>
    </div>
    <p>{monthly.stamps === 0 ? "Only visits with both litres and price count towards spend." :
      monthly.spendRecords + " of " + monthly.stamps + " " + month + " " + (monthly.stamps === 1 ? "visit has" : "visits have") + " both litres and price recorded."}</p>
    {!personal.fills.length && <div className="refill-empty"><FuelIcon size={23}/>No recorded visits yet.</div>}
    {months.history.flatMap(group => group.fills.map(fill => {
      const station = fill.stationId ? stations.get(fill.stationId) : undefined;
      const {spendCents} = fillPerformance(fill);
      const info = [
        isFuel(fill.grade) && fuelShort[fill.grade],
        fill.litres !== undefined && fill.litres + " L",
        fill.paidCpl !== undefined && fill.paidCpl.toFixed(1) + "¢/L",
        fill.odometerKm !== undefined && fill.odometerKm.toLocaleString("en-AU") + " km",
      ].filter(Boolean).join(" · ");
      return <button key={fill.id} type="button" className="refill-record" onClick={() => openEdit(fill)}>
        {station ? <Brand site={station}/> : <span className="refill-fallback"><FuelIcon size={20}/></span>}
        <span className="refill-entry">
          <strong>{receiptDate.format(Date.parse(fill.at))}{station && " · " + station.name}</strong>
          <small>{info || "Visit logged"}</small>
        </span>
        {spendCents !== null && <b>{dollars.format(spendCents / 100)}</b>}
        <ChevronRight size={16}/>
      </button>;
    }))}
    <button type="button" className="refill-link" onClick={openPerformance}>View fuel performance <ChevronRight size={16}/></button>
  </article>;
}

export function RefillCard(props: Props) {
  return <FuelCard key={props.personal.vehicleId} {...props} passive={props.mode === "passive"}
    renderCard={controls => <Summary props={props} controls={controls}/>}/>;
}

function FuelView({props, controls}: ViewProps) {
  const {logStation, board, personal, onLogOpened} = props;
  const opened = useRef<string | null>(null);
  useEffect(() => {
    // Navigation may leave the previous board on screen while the requested
    // station loads. Never prefill the receipt with that earlier price.
    if (!logStation) { opened.current = null; return; }
    if (opened.current === logStation || !personal.loaded || board?.selected?.id !== logStation) return;
    opened.current = logStation;
    controls.openSelectedLog();
    onLogOpened?.();
  }, [logStation, board, personal.loaded, controls, onLogOpened]);
  return <div className="refill-view">
      <div className="refill-stack">
        <Summary props={{...props, openHistory: controls.openPerformance}} controls={controls}/>
        <Vehicle props={props}/>
        {props.mode !== "passive" && <article className="refill-panel">
          <div className="refill-between">
            <h2>Price alerts</h2>
            <button type="button" className="refill-link" onClick={props.openAlerts}>Manage alerts <ChevronRight size={16}/></button>
          </div>
          <p>Choose which price changes to hear about on this device.</p>
        </article>}
      </div>
      <Records props={props} controls={controls}/>
    </div>;
}

export function MyFuel(props: Props) {
  return <FuelCard key={props.personal.vehicleId} {...props} passive={props.mode === "passive"}
    renderCard={controls => <FuelView props={props} controls={controls}/>}/>;
}
