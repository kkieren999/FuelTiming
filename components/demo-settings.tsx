import { publicLive, uiPath, pricesPath } from "../lib/public-deployment";
import { useState } from "react";
import { PredictionPerformance } from "./prediction-performance";
import { QldDataNotice } from "./qld-data-notice";
import {
  BriefcaseBusiness,
  Check,
  ChevronDown,
  ChevronRight,
  Fuel,
  House,
  MapPinned,
  Search,
  Settings2,
  WalletCards,
} from "lucide-react";
import { freedomRate, isLockActive, offers, supportsLock } from "../lib/discounts";
import { alternative, fillQuote, type Preferences } from "../lib/demo-preferences";
import { money, toggle } from "../lib/replay";
import type { Board } from "../lib/board";
import { fuelName, fuelShort, type Fuel as Grade } from "../lib/fuels";
import { FuelPicker } from "./fuel-picker";
import { VehicleSettings } from "./vehicle-settings";
import { activeVehicle, type Garage, type Vehicle } from "../lib/vehicle-garage";
import type { PersonalFuel } from "./personal-fuel";

type Props = { board: Board; prefs: Preferences; update: (options: Partial<Preferences>) => void };

function DiscountOptions({ prefs, update }: Pick<Props, "prefs" | "update">) {
  if (prefs.grade === "Opal" || prefs.grade === "E85") return null;
  const available = prefs.grade === "LPG" ? offers.filter((o) => o.id === "racq") : offers;
  return available.map((offer) => (
    <label key={offer.id} className="ft-offer">
      <input
        type="checkbox"
        checked={prefs.enabled.includes(offer.id)}
        onChange={() => update({ enabled: toggle(prefs.enabled, offer.id) })}
      />
      <span>
        <b>{offer.name}</b>
        <small>{offer.description}</small>
      </span>
      <strong>{offer.id === "freedom" ? freedomRate(prefs.grade) + "¢/L" : offer.rate}</strong>
    </label>
  ));
}

export function DemoWallet({ board, prefs, update, date, viewStation }: Props & { date: string; viewStation:(id:string)=>void }) {
  const deal = board.selected && fillQuote(board.selected, prefs, date);
  const other = deal && board.selected && alternative(board.sites ?? [],board.selected.id,prefs,date,deal.total);
  const lock = prefs.lock;
  const [price, setPrice] = useState("");
  return (
    <div className="ft-options">
      {prefs.primary && (
        <section className="ft-card">
          <h2>
            <WalletCards size={19} />
            {board.selected?.name ?? "Choose a station"}
          </h2>
          {deal ? (
            <>
              <strong className="ft-large">
                {money(deal.total)} <small>for {prefs.litres} L</small>
              </strong>
              <p>
                {deal.offer
                  ? deal.offer +
                    " saves " +
                    money((deal.discount * prefs.litres) / 100) +
                    " on this fill."
                  : "No matching discount selected."}
              </p>
            </>
          ) : (
            <p>No price available for {fuelName[prefs.grade]}.</p>
          )}
        </section>
      )}
      {other && <button className="ft-card ft-line-item ft-wallet-alternative" onClick={()=>viewStation(other.site.id)}>
        <WalletCards size={20}/>
        <span><strong>Save {money(other.saving)} at {other.site.name}</strong>
          <small>With {other.offer}, before travel costs</small></span>
        <ChevronRight size={18}/>
      </button>}
      <section className="ft-card">
        <h2>My discounts</h2>
        <p>
          {prefs.grade === "LPG"
            ? "For LPG, only RACQ at Caltex is modelled."
            : prefs.grade === "Opal" || prefs.grade === "E85"
              ? "No discounts are modelled for this fuel."
              : "Switch on offers you can use. These estimates assume eligibility and participating stations."}
        </p>
        <DiscountOptions prefs={prefs} update={update} />
      </section>
      <section className="ft-card">
        <h2>
          <Fuel size={19} />
          7-Eleven Fuel Lock
        </h2>
        <p>
          {supportsLock(prefs.grade)
            ? "Model a lock for seven calendar days. This won’t create or redeem a lock with 7-Eleven."
            : "Fuel Lock is unavailable for " + fuelName[prefs.grade] + (publicLive ? "." : " in the demo.")}
        </p>
        {lock && (
          <div className="ft-lock">
            <span>
              {fuelShort[lock.grade]} · {lock.price.toFixed(1)}¢/L
              <small>
                {isLockActive(lock, lock.grade, date) ? "From " + lock.start : "Expired"}
              </small>
            </span>
            <button onClick={() => update({ lock: null })}>Remove</button>
          </div>
        )}
        {supportsLock(prefs.grade) && (
          <form
            className="ft-inline"
            onSubmit={(event) => {
              event.preventDefault();
              update({ lock: { grade: prefs.grade, price: Number(price), start: date } });
              setPrice("");
            }}
          >
            <input
              type="number"
              required
              min="50"
              max="350"
              step="0.1"
              inputMode="decimal"
              aria-label="Locked price in cents per litre"
              value={price}
              placeholder={fuelShort[prefs.grade] + " price (¢/L)"}
              onChange={(e) => setPrice(e.target.value)}
            />
            <button className="ft-action">{lock ? "Replace" : "Add lock"}</button>
          </form>
        )}
      </section>
    </div>
  );
}

export function DemoSettings({
  board,
  prefs,
  update,
  changeGrade,
  viewPlace,
  geoKey,
  setGeoKey,garage,garageLoaded,personal,onSelectVehicle,onSaveVehicle,onArchiveVehicle,onRestoreVehicle,
}: Omit<Props,"board"> & {
  board: Board | null;
  changeGrade: (grade: Grade) => void;
  viewPlace: (suburb: string) => void;
  geoKey: string;
  setGeoKey: (key: string) => void;
  garage:Garage;garageLoaded:boolean;personal:PersonalFuel;onSelectVehicle:(id:string)=>void;onSaveVehicle:(v:Vehicle)=>void;onArchiveVehicle:(id:string)=>void;onRestoreVehicle:(id:string)=>void;
}) {
  const [key, setKey] = useState("");
  const vehicle=activeVehicle(garage);
  const suburbs = [...new Set(board?.sites?.map((site) => site.suburb))].sort();
  return (
    <div className="ft-options">
      <VehicleSettings garage={garage} loaded={garageLoaded&&personal.loaded} fills={personal.actualVehicleFills} now={personal.clock} onSelect={onSelectVehicle} onSave={onSaveVehicle} onArchive={onArchiveVehicle} onRestore={onRestoreVehicle}/>
      <section className="ft-card">
        <h2>
          <Settings2 size={19} />
          Fuel preferences
        </h2>
        <div className="ft-option-row">
          <span>Fuel grade</span>
          <FuelPicker value={vehicle.grade} change={changeGrade} />
        </div>
        <label className="ft-option-row">
          Typical fill
          <span className="ft-select">
            <select
              value={prefs.litres}
              onChange={(e) => update({ litres: Number(e.target.value) })}
            >
              {Array.from({ length: Math.min(100,Math.floor(vehicle.tankLitres??100))-4 }, (_, i) => (
                <option key={i} value={i + 5}>
                  {i + 5} L
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </span>
        </label>
        <label className="ft-option-row">
          Minimum saving
          <span className="ft-select">
            <select
              value={prefs.minimum}
              onChange={(e) => update({ minimum: Number(e.target.value) })}
            >
              {Array.from({ length: 21 }, (_, i) => (
                <option key={i} value={i}>
                  {money(i)}
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </span>
        </label>
        <p>
          Suggest a discounted station in Wallet within 5 km of your selected station when it saves at least
          this much per fill, before travel costs.
        </p>
      </section>
      <section className="ft-card">
        <h2>
          <MapPinned size={19} />
          Saved suburbs
        </h2>
        <p>Use the search button to find stations in a suburb.</p>
        <datalist id="ft-places">
          {suburbs.map((place) => (
            <option key={place} value={place} />
          ))}
        </datalist>
        {(["home", "work"] as const).map((type) => (
          <div key={type} className="ft-place">
            {type === "home" ? <House size={18} /> : <BriefcaseBusiness size={18} />}
            <input
              list="ft-places"
              placeholder={type === "home" ? "Home suburb" : "Work suburb"}
              aria-label={type === "home" ? "Home suburb" : "Work suburb"}
              maxLength={60}
              value={prefs[type]}
              onChange={(e) => update({ [type]: e.target.value })}
            />
            <button
              aria-label={"Find stations in " + type + " suburb"}
              disabled={!prefs[type].trim()}
              onClick={() => viewPlace(prefs[type].trim())}
            >
              <Search size={18} />
            </button>
          </div>
        ))}
      </section>
      <section className="ft-card">
        <h2>Street map</h2>
        <p>{geoKey ? "Geoapify · Light / Positron" : "OpenFreeMap · Light / Positron"}</p>
        {geoKey ? (
          <button className="ft-action" onClick={() => setGeoKey("")}>
            Switch to OpenFreeMap
          </button>
        ) : (
          <details>
            <summary>
              Use Geoapify <ChevronDown size={16} />
            </summary>
            <p>
              Use a browser key restricted to this site. It goes to Geoapify for maps and clears
              when you reload.
            </p>
            <form
              className="ft-inline"
              onSubmit={(e) => {
                e.preventDefault();
                if (key.trim()) {
                  setGeoKey(key.trim());
                  setKey("");
                }
              }}
            >
              <input
                type="password"
                value={key}
                required
                autoComplete="off"
                onChange={(e) => setKey(e.target.value)}
                aria-label="Geoapify browser key"
                placeholder="Geoapify key"
              />
              <button className="ft-action" disabled={!key.trim()}>
                <Check size={16} />
                Apply
              </button>
            </form>
          </details>
        )}
      </section>
      {publicLive&&<PredictionPerformance grade={prefs.grade}/>}
      <section className="ft-card">
        <h2>Data source</h2>
        <p><strong>{publicLive ? "Live Queensland prices" : "Simulated Queensland prices"}</strong>{publicLive ? " · reported pump prices" : " · not live advice."}</p>
        <p>{publicLive ? "Provisional timing estimates use the historical Brisbane E10 and U91 archive and current reported prices. Automatic learning updates daily. Use Price rise notifications in Settings to set up alerts for a supported station and fuel grade." : <>Brisbane timing model: E10 &amp; U91. {board?.timing && <>Simulated day {board.timing.day+1} · {board.timing.stepSeconds===10?"10-second":"5-minute"} replay step.</>}</>}</p>
        {!publicLive && <p>Changing your favourite leaves existing alerts in place. Use the bell to switch alerts to another station or grade.</p>}
        {publicLive && board?.source==="qld" && board.catalogueDelayed && <p><strong>Station directory refresh delayed</strong><br/>Station details may be older than usual. Fuel prices are checked separately; the directory will retry automatically if the failure is temporary.</p>}
        {publicLive && board?.learning && <p><strong>Automatic learning · {board.learning.mode==="validated"?"Validated":board.learning.mode==="held"?"Validation hold":"Collecting data"}</strong><br/>{board.learning.trainingThrough?"Trained through "+board.learning.trainingThrough+" · ":""}{board.learning.trainingDays} completed training windows · {board.learning.validationDays}/21 minimum validation days. A new model is used only after it passes the live validation gate.</p>}
        {publicLive && <QldDataNotice notice={board?.source === "qld" ? board.notice : undefined} />}
        <a
          className="ft-linkrow"
          href={uiPath(
            "/prices?view=board&grade=" +
            prefs.grade +
            (prefs.primary ? "&station=" + prefs.primary : "")
          )}
        >
          Price comparison board
          <ChevronRight size={16} />
        </a>
        <a className="ft-linkrow" href={uiPath("/replay")}>
          Historical replay · Brisbane E10 &amp; U91
          <ChevronRight size={16} />
        </a>
        <p>
          {publicLive ? "Historical replay only. " : "Simulated prices. "}Locations adapted from State of Queensland (Queensland Treasury) fuel
          reporting data for{" "}
          <a href="https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025">2025</a> and{" "}
          <a href="https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026">2026</a> under{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
        </p>
      </section>
    </div>
  );
}

