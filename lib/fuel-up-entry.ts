import type { Board } from "./board";
import type { Fuel } from "./fuels";
import type { Fill } from "./fuel-card";
import { parseOdometer } from "./vehicle-intelligence";

export type FuelUpContext = {
  grade: Fuel;
  stationId: string | undefined;
  stationName: string | undefined;
  source: "qld" | "demo" | null;
  quotedCpl: number | undefined;
  // A real purchase may prefill only a matching, current live pump quote.
  // A demo quote is usable as a value only in explicit sample mode.
  suggestedPaidCpl: number | undefined;
  simulationDay?: number;
};

export function fuelUpContext(board: Board | null, grade: Fuel, now: number, sample: boolean): FuelUpContext {
  const site = board?.grade === grade ? board.selected : null;
  const fresh = board && Number.isFinite(now) && Number.isFinite(board.checkedAt) &&
    board.checkedAt <= now && Number.isFinite(board.validForMs) && board.validForMs > 0 &&
    now - board.checkedAt < 30 * 60_000;
  const quotedCpl = fresh && site && site.reportedAt !== null && site.tenths != null &&
    Number.isFinite(site.tenths) && site.tenths > 0 && site.tenths <= 10_000 ? site.tenths / 10 : undefined;
  const source = quotedCpl === undefined ? null : board!.source;
  return {grade, stationId:site?.id, stationName:site?.name, source, quotedCpl,simulationDay:source==="demo"?board?.history?.day:undefined,
    suggestedPaidCpl:source === "qld" || (sample && source === "demo") ? quotedCpl : undefined};
}

function positive(raw: string, label: string, required = false): number | undefined {
  if (!raw.trim() && !required) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 1000) throw Error("Enter a valid " + label + ".");
  return n;
}

export function makeFuelUp(input: {
  context: FuelUpContext; atStation: boolean; tank: "full" | "partial";
  litres: string; fullLitres?: string; price: string; odometer?:string; sample: boolean; id: string; vehicleId: string; now: number;
}): Fill {
  const {context, atStation, tank, sample, id, vehicleId, now} = input;
  const litres = tank === "partial" ? positive(input.litres, "number of litres", true) : positive(input.fullLitres??"", "number of litres");
  const paidCpl = positive(input.price, "price in cents per litre");
  const matched = atStation && !!context.stationId;
  const pumpCpl = matched && (context.source === "qld" || (sample && context.source === "demo"))
    ? context.quotedCpl : undefined;
  return {id,vehicleId,at:new Date(now).toISOString(),grade:context.grade,
    stationId:matched?context.stationId:undefined,fullTank:tank==="full",litres,paidCpl,pumpCpl,odometerKm:parseOdometer(input.odometer)};
}
