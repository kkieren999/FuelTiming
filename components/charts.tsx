import { useEffect, useId, useRef, useState } from "react";
import { dateAt, formatDate } from "../lib/replay";
import type { Grade, Station } from "../lib/types";

type Series = (number | null)[];

export function PriceDial({ pump, low, high }: { pump: number; low: number; high: number }) {
  const ratio = high === low ? 0.5 : Math.min(1, Math.max(0, (pump - low) / (high - low)));
  const polar = (t: number, r: number) => {
    const angle = ((158 + t * 224) * Math.PI) / 180;
    return [130 + r * Math.cos(angle), 122 + r * Math.sin(angle)];
  };
  const [cx, cy] = polar(ratio, 102);
  return (
    <svg
      className="dial"
      viewBox="0 0 260 201"
      role="img"
      aria-label={`Pump price ${pump.toFixed(1)} cents per litre. 30-day range ${low.toFixed(1)} to ${high.toFixed(1)} cents.`}
    >
      {Array.from({ length: 65 }, (_, i) => {
        const t = i / 64,
          [x, y] = polar(t, 94),
          [a, b] = polar(t, 110);
        return (
          <line
            key={i}
            x1={x}
            y1={y}
            x2={a}
            y2={b}
            stroke={`hsl(${158 - 145 * t} 80% ${65 + 4 * t}%)`}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        );
      })}
      <circle cx={cx} cy={cy} r="8.5" fill="#064e3e" stroke="white" strokeWidth="4" />
      <g fill="white" textAnchor="middle">
        <text x="130" y="82" fontSize="12" fontWeight="550" fill="#c4dbd2">
          Pump price
        </text>
        <text x="130" y="128" className="dial-num">
          {pump.toFixed(1)}
          <tspan dy="-11" dx="2" fontSize="23">
            ¢
          </tspan>
        </text>
        <text x="130" y="149" fontSize="12" fill="#c4dbd2">
          per litre
        </text>
        <text x="39" y="190" fontSize="12" fontWeight="600">
          {low.toFixed(1)}¢
        </text>
        <text x="221" y="190" fontSize="12" fontWeight="600">
          {high.toFixed(1)}¢
        </text>
        <text x="130" y="190" fontSize="11" fill="#c4dbd2">
          30-day range
        </text>
      </g>
    </svg>
  );
}

export function PriceHistory({
  station,
  grade,
  start,
  index,
  median,
  onPick,
}: {
  station: Station;
  grade: Grade;
  start: string;
  index: number;
  median: Series;
  onPick: (n: number) => void;
}) {
  const [period, setPeriod] = useState(90);
  const [hover, setHover] = useState<number | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(630);
  const id = useId();
  useEffect(() => {
    if (!holder.current) return;
    const observer = new ResizeObserver(([e]) =>
      setWidth(Math.max(240, Math.floor(e.contentRect.width))),
    );
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  const first = Math.max(0, index - period + 1);
  const series = station.prices[grade];
  const local = series.slice(first, index + 1),
    regional = median.slice(first, index + 1);
  const values = [...local, ...regional].filter((v): v is number => v != null);
  const min = Math.min(...values),
    max = Math.max(...values);
  const interval = Math.max(5, Math.ceil((max - min + 2) / 20) * 5);
  const bottom = Math.floor((min - 1) / 5) * 5;
  const count = Math.max(2, Math.ceil((max - bottom + 1) / interval));
  const top = bottom + count * interval;
  const w = width - 58,
    h = 181;
  const x = (day: number) => 40 + (w * (day - first)) / Math.max(1, index - first);
  const y = (v: number) => 12 + ((top - v) * h) / (top - bottom);
  const ticks = Math.min(index - first + 1, width < 480 ? 4 : 6);
  const active = Math.max(first, Math.min(index, hover ?? index));
  const at = (px: number) =>
    Math.max(first, Math.min(index, Math.round(first + ((px - 40) * (index - first)) / w)));
  function segments(data: Series) {
    const groups: string[][] = [];
    let gap = true;
    data.forEach((v, i) => {
      if (v == null) {
        gap = true;
        return;
      }
      if (gap) groups.push([]);
      groups.at(-1)!.push(`${x(i + first)},${y(v)}`);
      gap = false;
    });
    return groups;
  }
  return (
    <section
      className="panel chart-card"
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setHover(null);
      }}
    >
      <div className="between chart-heading">
        <h2>Price history</h2>
        <div className="segments" aria-label="Chart range">
          {[30, 90, 180, 365].map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => {
                setPeriod(p);
                setHover(null);
              }}
            >
              {p === 365 ? "1Y" : p + "D"}
            </button>
          ))}
        </div>
      </div>
      <div className="legend">
        <span>
          <i />
          Station pump price
        </span>
        <span>
          <i />
          Brisbane median
        </span>
      </div>
      <div className="plot" ref={holder}>
        {values.length && index > first ? (
          <>
            <svg
              viewBox={`0 0 ${width} 229`}
              role="slider"
              aria-label="Price on date. Use arrow keys to inspect and Enter to replay."
              aria-valuemin={first}
              aria-valuemax={index}
              aria-valuenow={active}
              aria-valuetext={`${formatDate(dateAt(start, active))}, station ${series[active] ?? "unavailable"}, median ${median[active]?.toFixed(1) ?? "unavailable"} cents`}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  onPick(active);
                  setHover(null);
                }
                if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                  e.preventDefault();
                  setHover(
                    Math.max(first, Math.min(index, active + (e.key === "ArrowRight" ? 1 : -1))),
                  );
                }
              }}
              onPointerMove={(e) =>
                setHover(at(e.clientX - e.currentTarget.getBoundingClientRect().left))
              }
              onPointerDown={(e) =>
                setHover(at(e.clientX - e.currentTarget.getBoundingClientRect().left))
              }
              onFocus={() => setHover((h) => h ?? index)}
              onBlur={() => setHover(null)}
            >
              <defs>
                <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#32b782" stopOpacity=".19" />
                  <stop offset="1" stopColor="#45bc90" stopOpacity=".005" />
                </linearGradient>
              </defs>
              {Array.from({ length: count + 1 }, (_, i) => bottom + interval * i).map((t) => (
                <g key={t}>
                  <line
                    x1="40"
                    y1={y(t)}
                    x2={width - 18}
                    y2={y(t)}
                    stroke="#e1e8e4"
                    strokeDasharray="3 4"
                  />
                  <text x="0" y={y(t) + 4}>
                    {t}¢
                  </text>
                </g>
              ))}
              {Array.from({ length: ticks }, (_, i) =>
                Math.round(first + ((index - first) * i) / (ticks - 1)),
              ).map((t) => (
                <text key={t} x={Math.min(width - 23, x(t))} y="220" textAnchor="middle">
                  {formatDate(dateAt(start, t), false)}
                </text>
              ))}
              {segments(local).map((pts, i) => (
                <polygon
                  key={i}
                  points={`${pts[0].split(",")[0]},${h + 12} ${pts.join(" ")} ${pts.at(-1)!.split(",")[0]},${h + 12}`}
                  fill={`url(#${id})`}
                />
              ))}
              {[regional, local].map((s, i) => (
                <g key={i}>
                  {segments(s).map((pts, n) =>
                    pts.length === 1 ? (
                      <circle
                        key={n}
                        cx={pts[0].split(",")[0]}
                        cy={pts[0].split(",")[1]}
                        r={3}
                        fill={i ? "#008463" : "#8295a8"}
                      />
                    ) : (
                      <polyline
                        key={n}
                        points={pts.join(" ")}
                        fill="none"
                        stroke={i ? "#008463" : "#8295a8"}
                        strokeWidth={i ? 2.8 : 2}
                        strokeDasharray={i ? undefined : "5 5"}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ),
                  )}
                  {s[active - first] != null && (
                    <circle
                      cx={x(active)}
                      cy={y(s[active - first]!)}
                      fill={i ? "#008463" : "#8295a8"}
                      stroke="white"
                      strokeWidth="2"
                      r="5"
                    />
                  )}
                </g>
              ))}
              {hover != null && (
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1="8"
                  y2="195"
                  stroke="#0b523c"
                  strokeOpacity=".4"
                  strokeDasharray="4 4"
                />
              )}
            </svg>
            {hover != null && (
              <div
                className="tooltip"
                style={{ left: Math.max(0, Math.min(width - 163, x(active) - 77)) }}
              >
                <strong>{formatDate(dateAt(start, active))}</strong>
                <div>
                  Station <b>{series[active] != null ? series[active]?.toFixed(1) + "¢" : "—"}</b>
                </div>
                <div>
                  Median <b>{median[active] != null ? median[active]?.toFixed(1) + "¢" : "—"}</b>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="empty">Choose a later date to see price history.</div>
        )}
      </div>
      <div className="chart-foot">
        <span>Daily close · Brisbane time</span>
        <button
          className="link"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            onPick(active);
            setHover(null);
          }}
        >
          {hover == null
            ? "Change replay date"
            : `Replay ${formatDate(dateAt(start, active), false)}`}
        </button>
      </div>
    </section>
  );
}
