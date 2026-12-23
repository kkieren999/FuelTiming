import { useEffect, useLayoutEffect, useRef } from "react";
import { ChevronDown, X } from "lucide-react";

type SheetProps = {
  open: boolean;
  setOpen: (open: boolean) => void;
  count: number;
  expandedId?: string;
  clearSelection?: () => void;
  discounts: React.ReactNode;
  children: React.ReactNode;
};

type Drag = {
  x: number;
  y: number;
  time: number;
  distance: number;
  pointer: number | null;
};

export function StationSheet({
  open,
  setOpen,
  count,
  expandedId,
  clearSelection,
  discounts,
  children,
}: SheetProps) {
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    const scroller = list.current!;
    if (!open) {
      scroller.scrollTop = 0;
      panel.current?.querySelector("details")?.removeAttribute("open");
    } else if (expandedId) {
      // Scroll the sheet only. Moving the page would also shift the map.
      const card = document.getElementById("station-" + expandedId);
      if (card && scroller.contains(card)) {
        scroller.scrollTop +=
          card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 4;
      }
    }
  }, [open, expandedId]);

  useEffect(() => {
    const sheet = panel.current!;
    const scroller = list.current!;
    let drag: Drag | undefined;

    function start(x: number, y: number, pointer: number | null) {
      drag = { x, y, time: performance.now(), distance: 0, pointer };
    }
    function move(x: number, y: number) {
      if (!drag) return;
      const delta = y - drag.y;
      if (!drag.distance) {
        if (Math.max(Math.abs(delta), Math.abs(x - drag.x)) < 6) return;
        if (Math.abs(delta) < Math.abs(x - drag.x) || (open ? delta < 0 : delta > 0)) {
          drag = undefined;
          return;
        }
        if (drag.pointer !== null) sheet.setPointerCapture(drag.pointer);
        sheet.dataset.dragging = "";
        suppressClick.current = true;
      }
      drag.distance = delta;
      sheet.style.setProperty("--st-drag", delta + "px");
    }
    function finish(cancelled = false) {
      const gesture = drag;
      drag = undefined;
      sheet.removeAttribute("data-dragging");
      sheet.style.removeProperty("--st-drag");
      if (!gesture || cancelled) return;
      const travel = gesture.distance * (open ? 1 : -1);
      const speed = travel / Math.max(1, performance.now() - gesture.time);
      if (travel >= 55 || (travel >= 22 && speed > 0.4)) setOpen(!open);
    }

    // The whole preview and the fixed grip support touch, mouse and pen dragging.
    function down(e: PointerEvent) {
      suppressClick.current = false;
      if (!e.isPrimary || e.button !== 0 || (open && !handle.current?.contains(e.target as Node)))
        return;
      start(e.clientX, e.clientY, e.pointerId);
    }
    function slide(e: PointerEvent) {
      if (drag?.pointer === e.pointerId) move(e.clientX, e.clientY);
    }
    function up(e: PointerEvent) {
      if (drag?.pointer === e.pointerId) finish(e.type === "pointercancel");
    }
    // Leave native momentum scrolling alone. Only a fresh downward pull from
    // the very top of the expanded list can dismiss the panel.
    function touch(e: TouchEvent) {
      if (!open || scroller.scrollTop > 0 || e.touches.length !== 1) return;
      start(e.touches[0].clientX, e.touches[0].clientY, null);
    }
    function pull(e: TouchEvent) {
      if (drag?.pointer !== null) return;
      if (e.touches.length !== 1 || !e.cancelable) return finish(true);
      const { clientX, clientY } = e.touches[0];
      // Claim even a small initial downward movement before the browser
      // starts its overscroll animation and stops sending cancellable events.
      if (drag.distance || clientY - drag.y > Math.abs(clientX - drag.x)) e.preventDefault();
      move(clientX, clientY);
    }
    function release(e: TouchEvent) {
      if (drag?.pointer === null) finish(e.type === "touchcancel");
    }
    sheet.addEventListener("pointerdown", down);
    sheet.addEventListener("pointermove", slide);
    sheet.addEventListener("pointerup", up);
    sheet.addEventListener("pointercancel", up);
    scroller.addEventListener("touchstart", touch, { passive: true });
    scroller.addEventListener("touchmove", pull, { passive: false });
    scroller.addEventListener("touchend", release);
    scroller.addEventListener("touchcancel", release);
    return () => {
      finish(true);
      sheet.removeEventListener("pointerdown", down);
      sheet.removeEventListener("pointermove", slide);
      sheet.removeEventListener("pointerup", up);
      sheet.removeEventListener("pointercancel", up);
      scroller.removeEventListener("touchstart", touch);
      scroller.removeEventListener("touchmove", pull);
      scroller.removeEventListener("touchend", release);
      scroller.removeEventListener("touchcancel", release);
    };
  }, [open, setOpen]);

  const countText = count + (count === 1 ? " station" : " stations");
  const order = clearSelection ? "selected station first" : "cheapest first";
  function clear() {
    clearSelection?.();
    if (list.current) list.current.scrollTop = 0;
    handle.current?.focus({ preventScroll: true });
  }
  return (
    <section
      ref={panel}
      className="st-sheet"
      data-open={open}
      aria-label="Stations in view"
      onClickCapture={(e) => {
        if (suppressClick.current && e.detail !== 0) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick.current = false;
        }
      }}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          handle.current?.focus({ preventScroll: true });
        } else if (clearSelection && e.key === "Escape") {
          clear();
        }
      }}
    >
      <h1>
        {clearSelection && (
          <button
            type="button"
            className="st-clear-selection"
            aria-label="Clear selection and show cheapest station"
            onClick={clear}
          >
            <X size={15} aria-hidden />
          </button>
        )}
        <button
          type="button"
          ref={handle}
          className="st-sheet-toggle"
          aria-expanded={open}
          aria-controls="st-visible-stations"
          aria-label={open ? "Show map" : "Show " + countText + " in view, " + order}
          onClick={() => setOpen(!open)}
        >
          {open
            ? clearSelection
              ? countText
              : countText + " in view"
            : clearSelection
              ? "Selected station"
              : "Cheapest in view"}
          <ChevronDown size={16} aria-hidden />
        </button>
      </h1>
      {discounts}
      <div className="st-sheet-scroll" id="st-visible-stations" ref={list}>
        {children}
      </div>
    </section>
  );
}
