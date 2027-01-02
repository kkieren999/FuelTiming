import { useId, useRef, useState } from "react";
import { BadgeCheck, ChevronRight, Info, LockKeyhole, Pencil, Plus, WalletCards, X } from "lucide-react";
import { freedomRate, isLockActive, offers, supportsLock } from "../lib/discounts";
import { alternative, fillQuote, type Preferences } from "../lib/demo-preferences";
import { money, toggle } from "../lib/replay";
import type { Board } from "../lib/board";
import { fuelName, fuelShort } from "../lib/fuels";
import { Brand } from "./station-brand";
import "./wallet-layout.css";

type Props = { board: Board; prefs: Preferences; update: (options: Partial<Preferences>) => void };

// Marks identify the petrol retailer, while names and eligibility come from the offer rules.
const offerBrands: Record<string, string> = {
  freedom: "Freedom Fuels",
  linkt: "7 Eleven",
  budget: "7 Eleven",
  racq: "Caltex",
  woolworths: "Ampol",
  origin: "EG Ampol",
  coles: "Shell",
};

function DiscountOptions({ prefs, update }: Pick<Props, "prefs" | "update">) {
  const available = prefs.grade === "Opal" || prefs.grade === "E85"
    ? []
    : prefs.grade === "LPG" ? offers.filter((offer) => offer.id === "racq") : offers;
  const count = available.filter((offer) => prefs.enabled.includes(offer.id)).length;
  const id = useId();

  return (
    <section className="ft-card ft-wallet-discounts">
      <div className="ft-wallet-heading">
        <h2>My discounts</h2>
        {available.length > 0 && <span className="ft-wallet-count">{count} on</span>}
      </div>
      <p className="ft-wallet-hint">
        {prefs.grade === "LPG"
          ? "For LPG, only RACQ at Caltex is modelled."
          : !available.length
            ? "No discounts are modelled for " + fuelName[prefs.grade] + "."
            : "Switch on offers you can use. We estimate the best eligible price at each station."}
      </p>
      {available.map((offer) => {
        const brand = offerBrands[offer.id];
        const description = id + offer.id;
        return (
          <button
            key={offer.id}
            type="button"
            role="switch"
            className="ft-wallet-offer"
            aria-label={offer.name}
            aria-describedby={description + " " + description + "-rate"}
            aria-checked={prefs.enabled.includes(offer.id)}
            onClick={() => update({ enabled: toggle(prefs.enabled, offer.id) })}
          >
            <Brand site={{ brand, name: offer.name }} />
            <span className="ft-wallet-copy">
              <b>{offer.name}</b>
              <small id={description}>{prefs.grade === "LPG" ? "Show your card at Caltex." : offer.description}</small>
            </span>
            <strong id={description + "-rate"}>
              {offer.id === "freedom" ? freedomRate(prefs.grade) + "¢/L" : offer.rate}
            </strong>
            <span className="ft-wallet-switch" aria-hidden />
          </button>
        );
      })}
      {available.length > 0 && (
        <p className="ft-wallet-note"><Info size={17} aria-hidden />
          Check eligibility and station participation with the retailer. Switching on an offer won’t enrol you.
        </p>
      )}
    </section>
  );
}

function WalletLock({ prefs, update, date }: Pick<Props, "prefs" | "update"> & { date: string }) {
  const { lock, grade } = prefs;
  const supported = supportsLock(grade);
  const sheet = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [price, setPrice] = useState("");

  function openLock() {
    setPrice(lock?.grade === grade ? lock.price.toFixed(1) : "");
    sheet.current?.showModal();
  }

  return (
    <section className="ft-card ft-wallet-lock">
      <div className="ft-wallet-heading">
        <h2>Fuel Lock</h2>
        <LockKeyhole size={19} aria-hidden />
      </div>
      <div className="ft-wallet-retailer">
        <Brand site={{ brand: "7 Eleven", name: "7-Eleven" }} />
        <div>
          <h3>7-Eleven</h3>
          {lock && (
            <p>{lock.price.toFixed(1)}¢/L · {fuelShort[lock.grade]} · {isLockActive(lock, lock.grade, date)
              ? "From " + lock.start : "Expired"}</p>
          )}
          {!lock && supported && <p>Add a price you’ve already locked.</p>}
          {!supported && <p>Fuel Lock is unavailable for {fuelName[grade]}.</p>}
        </div>
      </div>
      {supported && (
        <button className="ft-wallet-edit" type="button" aria-haspopup="dialog" onClick={openLock}>
          {lock ? <Pencil size={17} aria-hidden /> : <Plus size={17} aria-hidden />}
          {lock ? "Edit Fuel Lock" : "Add Fuel Lock"}
        </button>
      )}
      {lock && <button type="button" className="ft-wallet-remove" onClick={() => update({ lock: null })}>Remove lock</button>}
      {supported && (
        <>
          <p className="ft-wallet-hint">For comparison only. This won’t create or redeem a lock with 7-Eleven.</p>
          <dialog className="ft-pref-sheet" ref={sheet} aria-labelledby={title}>
            <form className="ft-pref-inner" onSubmit={(event) => {
              event.preventDefault();
              update({ lock: { grade, price: Number(price), start: date } });
              sheet.current?.close();
            }}>
              <div className="ft-pref-header">
                <h2 id={title}>7-Eleven Fuel Lock</h2>
                <button type="button" aria-label="Close Fuel Lock" onClick={() => sheet.current?.close()}>
                  <X size={20} aria-hidden />
                </button>
              </div>
              <label className="ft-pref-field">
                <span className="ft-pref-label">{fuelName[grade]} locked price (¢/L)</span>
                <input
                  type="number"
                  required
                  min="50"
                  max="350"
                  step="0.1"
                  inputMode="decimal"
                  aria-label="Locked price in cents per litre"
                  value={price}
                  placeholder="159.9"
                  onChange={(event) => setPrice(event.target.value)}
                />
              </label>
              <p className="ft-pref-note">
                {lock ? "This replaces your saved " + fuelShort[lock.grade] + " lock. " : ""}
                We model seven calendar days from {date}, with a maximum saving of 25¢/L.
                A lock can’t be combined with another 7-Eleven offer.
              </p>
              <button className="ft-pref-done" type="submit">{lock ? "Replace lock" : "Save lock"}</button>
            </form>
          </dialog>
        </>
      )}
    </section>
  );
}

export function Wallet({ board, prefs, update, date, viewStation }: Props & {
  date: string;
  viewStation: (id: string) => void;
}) {
  const site = prefs.primary && board.grade === prefs.grade ? board.selected : null;
  const deal = site && fillQuote(site, prefs, date);
  const other = deal && site && alternative(board.sites ?? [], site.id, prefs, date, deal.total);

  return (
    <div className="ft-wallet">
      <div className="ft-wallet-stack">
        <section className="ft-card ft-wallet-quote" aria-live="polite" aria-atomic="true">
          <h2><WalletCards size={19} aria-hidden />Your usual fill</h2>
          {site && deal && site.tenths !== null ? (
            <>
              <strong className="ft-wallet-total">{money(deal.total)} <small>for {prefs.litres} L</small></strong>
              <p>{site.name} · {fuelShort[prefs.grade]}</p>
              <div className="ft-wallet-prices">
                <span>Pump price <b>{(site.tenths / 10).toFixed(1)}¢/L</b></span>
                <span>Your price <b>{deal.price.toFixed(1)}¢/L</b></span>
              </div>
              <p className="ft-wallet-saving">
                {deal.offer ? (
                  <><BadgeCheck size={18} aria-hidden />Save {money((deal.discount * prefs.litres) / 100)} with {deal.offer}</>
                ) : "No eligible discount selected for this stop."}
              </p>
            </>
          ) : (
            <p className="ft-wallet-empty">
              {!prefs.primary ? "Choose a favourite in Stations to see your usual fill cost."
                : !site ? "Your selected station is unavailable."
                : site.reportedAt === null ? "No price reported for " + fuelName[prefs.grade] + " at " + site.name + "."
                : fuelName[prefs.grade] + " is temporarily unavailable at " + site.name + "."}
            </p>
          )}
        </section>
        {other && (
          <button className="ft-card ft-wallet-alternative" type="button" onClick={() => viewStation(other.site.id)}>
            <Brand site={other.site} />
            <span className="ft-wallet-copy">
              <b>Save {money(other.saving)} at {other.site.name}</b>
              <small>With {other.offer}, before travel costs</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>
        )}
        <WalletLock prefs={prefs} update={update} date={date} />
      </div>
      <DiscountOptions prefs={prefs} update={update} />
    </div>
  );
}
