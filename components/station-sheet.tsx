import { useRef } from "react";
import { ChevronDown, X } from "lucide-react";

type SheetProps = {
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  heading: string;
  clearSelection?: () => void;
  feedback?: { message: string; undo: () => void };
  children: React.ReactNode;
};

type Drag = {
  pointer: number;
  x: number;
  y: number;
  time: number;
  distance: number;
};

// The fixed preview can only slide out of view or return to its resting height.
export function StationSheet({
  hidden,
  setHidden,
  heading,
  clearSelection,
  feedback,
  children,
}: SheetProps) {
  const handle = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);

  function start(e: React.PointerEvent<HTMLElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick.current = false;
    drag.current = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      distance: 0,
    };
  }
  function move(e: React.PointerEvent<HTMLElement>) {
    const gesture = drag.current;
    if (!gesture || e.pointerId !== gesture.pointer) return;
    const dy = e.clientY - gesture.y;
    if (!suppressClick.current) {
      const dx = e.clientX - gesture.x;
      if (Math.max(Math.abs(dy), Math.abs(dx)) < 6) return;
      // An upward swipe on an already visible card must not turn into a tap.
      suppressClick.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (Math.abs(dx) > Math.abs(dy) || (hidden ? dy > 0 : dy < 0)) {
        drag.current = null;
        return;
      }
    }
    gesture.distance = dy;
    const stage = e.currentTarget.parentElement!;
    stage.dataset.dragging = "";
    stage.style.setProperty("--st-drag", dy + "px");
  }
  function finish(e: React.PointerEvent<HTMLElement>) {
    if (e.type === "lostpointercapture" && e.target !== e.currentTarget) return;
    const gesture = drag.current;
    if (!gesture || e.pointerId !== gesture.pointer) return;
    drag.current = null;
    const stage = e.currentTarget.parentElement!;
    stage.removeAttribute("data-dragging");
    stage.style.removeProperty("--st-drag");
    if (e.type !== "pointerup") return;
    const travel = gesture.distance * (hidden ? -1 : 1);
    const speed = travel / Math.max(1, e.timeStamp - gesture.time);
    if (travel >= 44 || (travel >= 20 && speed > 0.4)) setHidden(!hidden);
  }
  return (
    <section
      className="st-sheet"
      data-hidden={hidden}
      aria-label="Station prices"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onClickCapture={(e) => {
        if (suppressClick.current && e.detail !== 0) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick.current = false;
        }
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        if (clearSelection) clearSelection();
        else setHidden(true);
        handle.current?.focus({ preventScroll: true });
      }}
    >
      <h1>
        {clearSelection && !hidden && (
          <button
            type="button"
            className="st-clear-selection"
            aria-label="Clear selection and show cheapest station"
            onClick={() => {
              clearSelection();
              handle.current?.focus({ preventScroll: true });
            }}
          >
            <X size={15} aria-hidden />
          </button>
        )}
        <button
          type="button"
          ref={handle}
          className="st-sheet-toggle"
          aria-expanded={!hidden}
          aria-controls="st-visible-stations"
          aria-label={hidden ? "Show stations" : "Hide stations"}
          onClick={() => setHidden(!hidden)}
        >
          <span aria-live="polite">
            {hidden
              ? "Show stations"
              : (feedback?.message ?? (clearSelection ? "Selected station" : heading))}
          </span>
          <ChevronDown size={16} aria-hidden />
        </button>
        {!hidden && feedback && (
          <button
            type="button"
            className="st-undo"
            aria-label="Undo favourite change"
            onClick={() => {
              feedback.undo();
              handle.current?.focus({ preventScroll: true });
            }}
          >
            Undo
          </button>
        )}
      </h1>
      <div className="st-sheet-body" id="st-visible-stations" inert={hidden}>
        {children}
      </div>
    </section>
  );
}
