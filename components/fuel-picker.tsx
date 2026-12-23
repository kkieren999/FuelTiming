import { Check, ChevronDown, Fuel as Pump, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { fuelName, fuelShort, type Fuel } from "../lib/fuels";
import "./fuel-picker.css";

const groups: { title: string; rows: Fuel[][] }[] = [
  {
    title: "Petrol",
    rows: [
      ["E10", "U91"],
      ["P95", "P98"],
    ],
  },
  { title: "Diesel", rows: [["Diesel", "PremiumDiesel"]] },
  { title: "Other fuels", rows: [["LPG", "E85", "Opal"]] },
];
const rows = groups.flatMap((group) => group.rows);
const labels: Record<Fuel, string> = { ...fuelShort, Diesel: "Standard", PremiumDiesel: "Premium" };

const captions: Partial<Record<Fuel, string>> = {
  E10: "Ethanol blend",
  U91: "Unleaded",
  P95: "Premium",
  P98: "Premium",
};

function moveFocus(event: KeyboardEvent<HTMLButtonElement>, grade: Fuel) {
  const row = rows.findIndex((grades) => grades.includes(grade));
  const column = rows[row].indexOf(grade);
  // Keep the nearest column when moving between rows of different widths.
  const adjacent = (grades?: Fuel[]) =>
    grades?.[Math.floor(((column + 0.5) * grades.length) / rows[row].length)];
  const targets: Record<string, Fuel | undefined> = {
    ArrowLeft: rows[row][column - 1] ?? rows[row - 1]?.at(-1),
    ArrowRight: rows[row][column + 1] ?? rows[row + 1]?.[0],
    ArrowUp: adjacent(rows[row - 1]),
    ArrowDown: adjacent(rows[row + 1]),
    Home: rows[0][0],
    End: rows.at(-1)?.at(-1),
  };
  if (Object.hasOwn(targets, event.key)) {
    event.preventDefault();
    event.currentTarget
      .closest("dialog")
      ?.querySelector<HTMLButtonElement>(`[data-fuel="${targets[event.key]}"]`)
      ?.focus();
  }
}

export function FuelPicker({
  value,
  change,
  compact = false,
}: {
  value: Fuel;
  change: (value: Fuel) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDialogElement>(null);
  const title = useId();

  useLayoutEffect(() => {
    const button = trigger.current;
    const panel = menu.current;
    if (!open || !button || !panel) return;

    // A modal top layer keeps the dropdown clear of the fixed map and tab bar.
    if (!panel.open) panel.showModal();
    const position = () => {
      const anchor = button.getBoundingClientRect();
      const { width, height } = panel.getBoundingClientRect();
      const below = anchor.bottom + 8;
      const above = anchor.top - height - 8;
      const maxTop = window.innerHeight - height - 12;
      const top = below <= maxTop ? below : above >= 12 ? above : (window.innerHeight - height) / 2;
      const left = Math.min(anchor.right - width, window.innerWidth - width - 12);
      panel.style.left = Math.max(12, left) + "px";
      panel.style.top = Math.max(12, top) + "px";
    };
    position();
    panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="ft-fuel-trigger"
        data-fuel={value}
        data-compact={compact}
        ref={trigger}
        aria-label={"Fuel grade, " + fuelName[value]}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Pump size={16} aria-hidden />
        {compact ? fuelShort[value] : fuelName[value]}
        <ChevronDown size={15} aria-hidden />
      </button>
      {open && (
        <dialog
          className="ft-fuel-menu"
          ref={menu}
          aria-labelledby={title}
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus({ preventScroll: true });
          }}
        >
          <div className="ft-fuel-panel">
            <div className="ft-fuel-heading">
              <span id={title}>Choose fuel</span>
              <button
                type="button"
                className="ft-fuel-close"
                aria-label="Close fuel picker"
                onClick={() => menu.current?.close()}
              >
                <X size={18} aria-hidden />
              </button>
            </div>
            {groups.map(({ title, rows }) => (
              <div className="ft-fuel-group" key={title} role="group" aria-label={title}>
                <div className="ft-fuel-category">{title}</div>
                {rows.map((grades) => (
                  <div className="ft-fuel-row" key={grades[0]}>
                    {grades.map((grade) => (
                      <button
                        type="button"
                        key={grade}
                        className="ft-fuel-choice"
                        data-fuel={grade}
                        aria-label={fuelName[grade]}
                        aria-pressed={grade === value}
                        onKeyDown={(event) => moveFocus(event, grade)}
                        onClick={() => {
                          menu.current?.close();
                          if (grade !== value) change(grade);
                        }}
                      >
                        <span>
                          {labels[grade]}
                          {captions[grade] && <small>{captions[grade]}</small>}
                        </span>
                        {grade === value && <Check size={16} strokeWidth={3} aria-hidden />}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </dialog>
      )}
    </>
  );
}
