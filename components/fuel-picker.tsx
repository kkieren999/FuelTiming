import { ChevronDown } from "lucide-react";
import { fuelName, fuels, fuelShort, type Fuel } from "../lib/fuels";

// Keep the compact mobile control narrow while showing full names in the native picker.
export function FuelPicker({
  value,
  change,
  compact = false,
}: {
  value: Fuel;
  change: (value: Fuel) => void;
  compact?: boolean;
}) {
  return (
    <span className={compact ? "ft-grade" : "ft-select"}>
      {compact && <span aria-hidden>{fuelShort[value]}</span>}
      <select
        aria-label="Fuel grade"
        value={value}
        onChange={(e) => change(e.target.value as Fuel)}
      >
        {fuels.map((fuel) => (
          <option key={fuel} value={fuel}>
            {fuelName[fuel]}
          </option>
        ))}
      </select>
      <ChevronDown size={15} aria-hidden />
    </span>
  );
}
