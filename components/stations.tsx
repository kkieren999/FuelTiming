import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bookmark,
  ChevronDown,
  Clock3,
  Eye,
  Fuel,
  List,
  ListFilter,
  Map as MapIcon,
  MapPin,
  Navigation,
  SlidersHorizontal,
  LocateFixed,
  Maximize,
  Minus,
  Plus,
  Search,
  Star,
  X,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Map as StreetMap } from "maplibre-gl";
import type { Board, MapSite } from "../lib/board";
import { fuelName } from "../lib/fuels";
import { offers } from "../lib/discounts";
import { cost, money } from "../lib/replay";
import type { Preferences } from "../lib/demo-preferences";
import {
  cardPrice,
  offerName,
  stationCards,
  stationTitle,
  type StationCardData,
} from "../lib/station-cards";
import { displayPins, layoutStations, previewPins } from "../lib/station-viewport";
import { StationSheet } from "./station-sheet";
import { Brand } from "./station-brand";
import { publicLive } from "../lib/public-deployment";
import { stationSearch } from "../lib/station-search";
import {
  compareStop, defaultTrip, meetsLimits, travelCost, valueOrder,
  type ComparedStop, type TripPreferences,
} from "../lib/stop-comparison";
import "maplibre-gl/dist/maplibre-gl.css";
import "./stations.css";
import "./stop-list.css";

export type StationCamera = {
  center: [number, number];
  zoom: number;
  filter: string;
  grade: Board["grade"];
};
type StationProps = {
  camera: React.RefObject<StationCamera | null>;
  board: Board;
  prefs: Preferences;
  date: string;
  focusStation?: string;
  trip?: TripPreferences;
  onTrip?: (trip: TripPreferences) => void;
  onFuel?: (stationId: string) => void;
  choose: (id: string) => void;
  setFavourite: (id: string | null) => void;
  geoKey: string;
  gradePicker: React.ReactNode;
  footer: React.ReactNode;
  query: string;
  setQuery: (value: string) => void;
};
type Viewport = ReturnType<typeof layoutStations>;

const point = (site: MapSite): [number, number] => [site.lng, site.lat];

function positionMap(
  map: StreetMap,
  sites: MapSite[],
  focused: MapSite | undefined,
  filtered: boolean,
) {
  if (!sites.length) return;
  if ((!filtered && focused) || sites.length === 1) {
    map.easeTo({ center: point(filtered ? sites[0] : focused ?? sites[0]), zoom: filtered ? 14 : 11.45, duration: 350 });
    return;
  }
  const lngs = sites.map((s) => s.lng);
  const lats = sites.map((s) => s.lat);
  map.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    { padding: { top: 32, right: 65, bottom: 42, left: 24 }, maxZoom: 14, duration: 350 },
  );
}

type MapProps = Pick<StationProps, "geoKey" | "camera"> & {
  sites: StationCardData[];
  selected?: StationCardData;
  grade: Board["grade"];
  filter: string;
  pinnedId?: string;
  onPin: (id: string | undefined) => void;
  onFailure: () => void;
  children: (viewport: Viewport | undefined, recenter: () => void) => React.ReactNode;
};

// Keep pins inside the gesture target so dragging over a label still pans the map.
function PricePins({
  pins,
  map,
  pinnedId,
  onPin,
}: Pick<MapProps, "pinnedId" | "onPin"> & {
  pins: Viewport["pins"];
  map: StreetMap;
}) {
  return createPortal(
    <>
      <svg className="st-stems" width="100%" height="100%" aria-hidden>
        {pins.map(
          ({ site, x, y, left, top, dot, rank }) =>
            !dot && (
              <g key={site.id} data-rank={rank} data-pinned={site.id === pinnedId || undefined}>
                <line x1={x} y1={y} x2={left} y2={top} />
                <circle cx={x} cy={y} r={rank ? 4 : 3} />
                <circle
                  className="st-anchor-target"
                  cx={x}
                  cy={y}
                  r={11}
                  onClick={() => onPin(site.id)}
                />
              </g>
            ),
        )}
      </svg>
      {pins.map(({ site, left, top, dot, rank }) => (
        <button
          key={site.id}
          type="button"
          className={dot ? "st-pin st-dot" : "st-pin"}
          data-rank={rank}
          aria-pressed={site.id === pinnedId}
          aria-label={[rank && "Rank " + rank, site.name, cardPrice(site), site.deal?.offer]
            .filter(Boolean)
            .join(", ")}
          style={{ left, top }}
          onClick={() => onPin(site.id)}
        >
          <span>
            {!dot && (
              <>
                <Brand site={site} pin />
                {site.deal ? cardPrice(site) : <small>{cardPrice(site)}</small>}
                {rank && <b aria-hidden>{rank}</b>}
              </>
            )}
          </span>
        </button>
      ))}
    </>,
    map.getCanvasContainer(),
  );
}

function StationMap({
  camera,
  sites,
  selected,
  grade,
  filter,
  onPin,
  geoKey,
  pinnedId,
  onFailure,
  children,
}: MapProps) {
  const host = useRef<HTMLDivElement>(null);
  const initial = useRef(selected ?? sites[0]);
  const [map, setMap] = useState<StreetMap>();
  const [viewport, setViewport] = useState<Viewport>();
  const [loaded, setLoaded] = useState(false);
  const lastFilter = useRef<string | null>(null);
  const lastGrade = useRef<Board["grade"] | undefined>(undefined);
  const lastSize = useRef({ width: 0, height: 0 });

  useEffect(() => {
    let disposed = false;
    let instance: StreetMap | undefined;
    const fail = () => {
      if (!disposed) onFailure();
    };
    const deadline = window.setTimeout(fail, 18000);
    async function open() {
      const { default: maplibre } = await import("maplibre-gl");
      if (disposed || !host.current) return;
      const saved = camera.current;
      lastFilter.current = saved?.filter ?? null;
      lastGrade.current = saved?.grade;
      instance = new maplibre.Map({
        container: host.current,
        center: saved?.center ?? point(initial.current),
        zoom: saved?.zoom ?? 11.45,
        minZoom: 1,
        maxZoom: 18,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
        attributionControl: { compact: true },
        ...(geoKey
          ? { customAttribution: 'Powered by <a href="https://www.geoapify.com/">Geoapify</a>' }
          : {}),
        style: geoKey
          ? "https://maps.geoapify.com/v1/styles/positron/style.json?apiKey=" +
            encodeURIComponent(geoKey)
          : "https://tiles.openfreemap.org/styles/positron",
      });
      instance.touchZoomRotate.disableRotation();
      instance.on("load", () => {
        window.clearTimeout(deadline);
        if (!disposed) setLoaded(true);
      });
      // A failed style request is fatal. Occasional missing icons or glyphs are not.
      instance.on("error", () => {
        if (!instance?.getStyle()) fail();
      });
      setMap(instance);
    }
    void open().catch(fail);
    return () => {
      disposed = true;
      window.clearTimeout(deadline);
      instance?.remove();
    };
  }, [camera, geoKey, onFailure]);

  useEffect(() => {
    if (!map || !loaded) return;
    const redraw = () => {
      const { clientWidth, clientHeight } = map.getContainer();
      // Project only local candidates on each pan. At statewide zoom the
      // full price order still drives the labels and cards.
      const bounds = map.getBounds?.();
      const candidates = bounds ? sites.filter((s) => bounds.contains(point(s))) : sites;
      const next = layoutStations(
        candidates,
        (site) => map.project(point(site)),
        clientWidth,
        clientHeight,
        pinnedId,
      );
      const shrinking =
        clientHeight < lastSize.current.height || clientWidth < lastSize.current.width;
      lastSize.current = { width: clientWidth, height: clientHeight };
      if (
        pinnedId &&
        clientWidth &&
        clientHeight &&
        !next.pins.some(({ site }) => site.id === pinnedId)
      ) {
        // Restoring the cards can cover a pin picked at the edge of the larger map.
        // Keep that pick in view, but let a deliberate pan clear the preview.
        const pick = shrinking && sites.find((site) => site.id === pinnedId);
        if (pick) {
          map.easeTo({ center: point(pick), duration: 0 });
          return;
        }
        onPin(undefined);
      }
      setViewport(next);
    };
    const remember = () => {
      camera.current = { center: map.getCenter().toArray(), zoom: map.getZoom(), filter, grade };
      redraw();
    };
    map.on("move", redraw);
    map.on("moveend", remember);
    map.on("resize", redraw);
    // A price refresh, discount or pin selection must not move the camera.
    if (lastFilter.current !== filter) {
      positionMap(map, sites, selected, !!filter);
      lastFilter.current = filter;
    } else if (lastGrade.current !== grade) {
      // Keep the previous area for comparison unless the new fuel has no
      // stations there, e.g. switching from E10 in Brisbane to Opal.
      const { clientWidth, clientHeight } = map.getContainer();
      const nearby = sites.some((site) => {
        const { x, y } = map.project(point(site));
        return x >= 0 && x <= clientWidth && y >= 0 && y <= clientHeight;
      });
      if (!nearby) positionMap(map, sites, undefined, true);
    }
    lastGrade.current = grade;
    redraw();
    return () => {
      map.off("move", redraw);
      map.off("moveend", remember);
      map.off("resize", redraw);
    };
  }, [map, loaded, filter, grade, selected, sites, camera, pinnedId, onPin]);

  const recenter = () => {
    if (map) positionMap(map, sites, selected, !!filter);
  };
  return (
    <>
      <div
        className="st-map"
        role="group"
        aria-label="Queensland fuel stations"
        onClick={(event) => {
          if (event.target instanceof HTMLCanvasElement) onPin(undefined);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onPin(undefined);
        }}
      >
        <div className="st-map-host" ref={host} />
        {map && viewport && (
          <PricePins pins={displayPins(viewport.pins)} map={map} pinnedId={pinnedId} onPin={onPin} />
        )}
        {!loaded && (
          <span className="st-loader" role="status">
            Loading street map…
          </span>
        )}
        <div className="st-map-tools">
          <button type="button" aria-label="Zoom in" onClick={() => map?.zoomIn()}>
            <Plus size={19} />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => map?.zoomOut()}>
            <Minus size={19} />
          </button>
          <button type="button" aria-label="Recenter map" onClick={recenter}>
            <LocateFixed size={18} />
          </button>
          <button
            type="button"
            aria-label={filter ? "Fit all matching stations" : "Fit all Queensland stations"}
            onClick={() => map && positionMap(map, sites, undefined, true)}
          >
            <Maximize size={18} />
          </button>
        </div>
      </div>
      {children(viewport, recenter)}
    </>
  );
}


type CardProps = {
  site: StationCardData;
  rank?: number;
  primary: boolean;
  onOpen: (id: string) => void;
  onStar: (id: string) => void;
};

const StationCard = memo(function StationCard({ site, primary, rank, onOpen, onStar }: CardProps) {
  const { deal, fromPrimary } = site;
  const { name, location } = stationTitle(site);
  return (
    <article className="st-card" data-rank={rank} id={"station-" + site.id}>
      <button
        type="button"
        className="st-row"
        aria-haspopup="dialog"
        onClick={() => onOpen(site.id)}
        aria-label={[
          rank && "Rank " + rank,
          site.name,
          cardPrice(site),
          deal?.offer && deal.offer + " minus " + deal.discount + " cents per litre",
          primary && "Dashboard favourite",
        ]
          .filter(Boolean)
          .join(", ")}
      >
        <Brand site={site} rank={rank} />
        <span className="st-identity">
          <strong>{name}</strong>
          <small>
            {location}
            {!primary && fromPrimary != null && (
              <>
                {" "}
                · <span>{fromPrimary.toFixed(1)} km</span>
              </>
            )}
          </small>
        </span>
        <span className="st-quote">
          {deal ? (
            <strong>
              {deal.price.toFixed(1)}
              <span>¢</span>
            </strong>
          ) : (
            <small>{cardPrice(site)}</small>
          )}
          {deal?.offer && (
            <span className="st-offer">
              {offerName(deal.offer)} <b>−{deal.discount}¢</b>
            </span>
          )}
        </span>
      </button>
      <button
        type="button"
        className="st-star"
        aria-label={site.name + " as dashboard favourite"}
        aria-pressed={primary}
        onClick={() => onStar(site.id)}
      >
        <Star size={21} strokeWidth={1.8} aria-hidden />
      </button>
    </article>
  );
});

function StationDialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="st-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="st-dialog-inner">
        <div className="st-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="st-close-detail"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function StationDetails({
  board,
  prefs,
  onStar,
  site,
  footer,
}: Pick<StationProps, "board" | "prefs" | "footer"> & Pick<CardProps, "site" | "onStar">) {
  const primary = prefs.primary === site.id;
  const { deal } = site;
  const signal = board.timing?.current;
  const action = signal?.siteId === site.id ? signal.action : undefined;
  const Trend =
    action === "Fill up"
      ? TrendingUp
      : action === "Watch"
        ? Eye
        : action === "Wait"
          ? TrendingDown
          : Clock3;
  const instruction = deal?.isLock
    ? "Use your active Fuel Lock in the 7-Eleven app."
    : deal?.offer === "Origin + Woolworths"
      ? "Use your Origin offer and eligible Woolworths fuel voucher."
      : offers.find((item) => item.name === deal?.offer)?.description;
  return (
    <div className="st-detail">
      <div className="st-detail-place">
        <Brand site={site} />
        <div>
          <strong>
            {cardPrice(site)}
            {deal && "/L"}
          </strong>
          <p>{site.address}</p>
        </div>
      </div>
      {deal && (
        <div className="st-cost">
          <span>
            {prefs.litres} L fill<strong>{money(deal.total)}</strong>
          </span>
          {deal.offer && (
            <span>
              You save<strong>{money(cost(deal.discount, prefs.litres))}</strong>
            </span>
          )}
        </div>
      )}
      {deal?.offer && (
        <p className="st-redeem">
          <b>
            {deal.offer} · {deal.discount}¢/L off
          </b>
          {instruction}
        </p>
      )}
      {action && deal && (
        <p className="st-outlook" data-action={action}>
          <Trend size={15} />
          {action === "Fill up" ? "Fill up soon" : action} · 7-day outlook
        </p>
      )}
      <button
        type="button"
        className="st-primary"
        aria-pressed={primary}
        onClick={(event) => {
          onStar(site.id);
          event.currentTarget.closest("dialog")?.close();
        }}
      >
        <Star size={17} fill={primary ? "currentColor" : "none"} aria-hidden />
        {primary ? "Remove favourite" : "Use on dashboard"}
      </button>
      {footer}
    </div>
  );
}

export function Stations(props: StationProps) {
  return publicLive || props.onTrip ? <StationFinder {...props} /> : <StationPreview {...props} />;
}

function StationPreview(props: StationProps) {
  const { board, prefs, choose, geoKey, date, focusStation, query, setQuery } = props;
  const [pinnedId, setPinnedId] = useState<string>();
  const [detailId, setDetailId] = useState(focusStation);
  const [hidden, setHidden] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fallbackLimit, setFallbackLimit] = useState(20);
  const [change, setChange] = useState<{ previous: Preferences["primary"] }>();
  useEffect(() => {
    if (!change) return;
    const timer = window.setTimeout(() => setChange(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [change]);
  function toggleFavourite(id: string) {
    setChange({ previous: prefs.primary });
    props.setFavourite(prefs.primary === id ? null : id);
  }
  function undoFavourite() {
    if (!change) return;
    props.setFavourite(change.previous);
    setChange(undefined);
  }
  const onFailure = useCallback(() => {
    setPinnedId(undefined);
    setHidden(false);
    setFallbackLimit(20);
    setFailed(true);
  }, []);
  const pin = useCallback(
    (id?: string) => {
      setPinnedId((current) => (!hidden && current === id ? undefined : id));
      if (id) setHidden(false);
    },
    [hidden],
  );
  const sites = useMemo(
    () => stationCards(board.sites ?? [], prefs, date, query),
    [board.sites, prefs, date, query],
  );
  const selected = sites.find((s) => s.id === board.selected?.id);
  const detail = sites.find((s) => s.id === detailId);
  function search(value: string) {
    setQuery(value);
    setFallbackLimit(20);
    setPinnedId(undefined);
    setHidden(false);
  }
  function inspect(id: string) {
    setDetailId(id);
    choose(id);
  }
  function results(view?: Viewport, recenter?: () => void) {
    const preview = previewPins(view?.pins ?? [], pinnedId);
    const hasPick = pinnedId && preview[0]?.site.id === pinnedId;
    const cards = preview;
    return (
      <StationSheet
        hidden={hidden}
        setHidden={setHidden}
        heading="Cheapest in view"
        clearSelection={hasPick ? () => pin(undefined) : undefined}
        feedback={
          change && {
            message: prefs.primary ? "Favourite saved" : "Favourite removed",
            undo: undoFavourite,
          }
        }
      >
        {cards.length ? (
          <section
            className="st-list"
            aria-label={hasPick ? "Selected station and nearby prices" : "Lowest prices"}
          >
            {cards.map(({ site, rank }) => (
              <StationCard
                key={site.id}
                site={site}
                primary={prefs.primary === site.id}
                rank={rank ?? undefined}
                onOpen={inspect}
                onStar={toggleFavourite}
              />
            ))}
          </section>
        ) : view ? (
          <div className="st-empty" role="status">
            <p>No matching stations in view.</p>
            <button type="button" onClick={recenter}>
              Return to stations
            </button>
          </div>
        ) : null}
      </StationSheet>
    );
  }
  return (
    <div className="st-tab">
      <div className="st-tools">
        <div className="st-query">
          <Search size={18} aria-hidden />
          <input
            type="search"
            placeholder="Station or place"
            aria-label="Search for a station"
            value={query}
            maxLength={80}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && sites.length === 1) {
                inspect(sites[0].id);
                e.currentTarget.blur();
              }
            }}
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => search("")}>
              <X size={17} />
            </button>
          )}
        </div>
        {props.gradePicker}
      </div>
      {!sites.length ? (
        <div className="st-empty" role="status">
          <p>No matching stations for {fuelName[board.grade]}.</p>
          <button type="button" onClick={() => search("")}>
            Show all stations
          </button>
        </div>
      ) : (
        <div className="st-stage" data-hidden={hidden} data-map-failed={failed}>
          {failed ? (
            <>
              <div className="st-empty st-map-failure">
                <p role="status">
                  Map unavailable. {geoKey && "Check your Geoapify key in Settings. "}Showing the
                  lowest matching prices.
                </p>
                <button type="button" onClick={() => setFailed(false)}>
                  Retry map
                </button>
              </div>
              <section className="st-fallback-results" aria-label="Station prices">
                <div className="st-fallback-heading">
                  <div>
                    <h1>Lowest prices</h1>
                    <p>Showing {Math.min(fallbackLimit, sites.length)} of {sites.length} matching stations</p>
                  </div>
                  {change && (
                    <div className="st-fallback-feedback" role="status">
                      <span>{prefs.primary ? "Favourite saved" : "Favourite removed"}</span>
                      <button type="button" onClick={undoFavourite}>Undo</button>
                    </div>
                  )}
                </div>
                <div className="st-fallback-scroll">
                  <div className="st-fallback-list" aria-label="Lowest prices">
                    {sites.slice(0, fallbackLimit).map(site => (
                      <StationCard
                        key={site.id}
                        site={site}
                        primary={prefs.primary === site.id}
                        onOpen={inspect}
                        onStar={toggleFavourite}
                      />
                    ))}
                  </div>
                  {sites.length > fallbackLimit && (
                    <button className="st-fallback-more" type="button"
                      onClick={() => setFallbackLimit(limit => limit + 20)}>
                      Show more stations
                    </button>
                  )}
                </div>
              </section>
            </>
          ) : (
            <StationMap
              key={geoKey ? "geo" : "open"}
              camera={props.camera}
              sites={sites}
              grade={board.grade}
              filter={query.trim()}
              selected={selected}
              pinnedId={pinnedId}
              onPin={pin}
              geoKey={geoKey}
              onFailure={onFailure}
            >
              {results}
            </StationMap>
          )}
        </div>
      )}
      {detail && (
        <StationDialog title={detail.name} close={() => setDetailId(undefined)}>
          <StationDetails
            footer={props.footer}
            site={detail}
            board={board}
            prefs={prefs}
            onStar={toggleFavourite}
          />
        </StationDialog>
      )}
    </div>
  );
}

type TripControls = {
  trip: TripPreferences;
  onTrip: (trip: TripPreferences) => void;
};

function numberField(form: FormData, key: string) {
  const raw = form.get(key);
  return raw === null || raw === "" ? null : Number(raw);
}

export function TripDialog({ trip, onTrip, close, minimum = 0 }: TripControls & {
  close: () => void;
  minimum?: number;
}) {
  return (
    <StationDialog title="Detour limits" close={close}>
      <form className="sl-form" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onTrip({
          ...trip,
          minimum: numberField(form, "minimum"),
          maxMinutes: numberField(form, "maxMinutes"),
          consumption: numberField(form, "consumption"),
        });
        close();
      }}>
        <p>Choose when a different stop is worth the drive. Add extra kilometres and minutes in each station’s details.</p>
        <label>Minimum saving ($)
          <input type="number" name="minimum" min="0" max="100" step="0.01" inputMode="decimal"
            placeholder={minimum.toFixed(2)} defaultValue={trip.minimum ?? ""} />
        </label>
        <label>Maximum extra minutes
          <input type="number" name="maxMinutes" min="0" max="1440" inputMode="numeric"
            placeholder="No limit" defaultValue={trip.maxMinutes ?? ""} />
        </label>
        <label>Fuel use (L/100 km)
          <input type="number" name="consumption" min="0.1" max="100" step="0.1" inputMode="decimal"
            placeholder="Optional" defaultValue={trip.consumption ?? ""} />
        </label>
        <p>Leave these blank for a {money(minimum)} minimum and no time limit. A time limit requires a travel time for each alternative. Fuel use is needed to price extra kilometres.</p>
        <button className="st-primary" type="submit">Save limits</button>
      </form>
    </StationDialog>
  );
}

type SortBy = "value" | "price" | "distance";
const sortNames = { value: "Best value", price: "Lowest price", distance: "Distance" };
const brisbaneTime = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Brisbane", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});
type StopRow = { site: StationCardData; stop: ComparedStop | null };
type FinderActions = {
  open: (id: string) => void;
  follow: (id: string) => void;
  limits: () => void;
};

function RowButton({ row, usual, followed, pinned, open, follow }: {
  row: StopRow;
  usual: boolean;
  followed: boolean;
  pinned: boolean;
} & Pick<FinderActions, "open" | "follow">) {
  const { site, stop } = row;
  const { name, location } = stationTitle(site);
  return (
    <div className="sl-row" data-pinned={pinned || undefined}>
      <button type="button" className="sl-inspect" aria-haspopup="dialog" onClick={() => open(site.id)}>
        <Brand site={site} />
        <span className="sl-name">
          <strong>{name}</strong>
          <small>{location}{usual ? " · Usual stop" : site.fromPrimary != null
            ? " · " + site.fromPrimary.toFixed(1) + " km" : ""}</small>
          {site.deal?.offer && <small className="sl-discount">{offerName(site.deal.offer)} · {site.deal.discount}¢ off/L</small>}
        </span>
        <span className="sl-amount">
          {stop ? (
            <>
              <strong>{stop.price.toFixed(1)}<span>¢</span></strong>
              <small>{money(stop.total)} fill</small>
            </>
          ) : <small>{cardPrice(site)}</small>}
        </span>
      </button>
      <button type="button" className="sl-bookmark" aria-label={(followed ? "Unfollow " : "Follow ") + site.name}
        aria-pressed={followed} onClick={() => follow(site.id)}>
        <Bookmark size={19} fill={followed ? "currentColor" : "none"} aria-hidden />
      </button>
    </div>
  );
}

function StopResults({ rows, base, trip, sort, follow, open, limits, pinned, count, more,
  map, local, showAll, recenter, prefs, clear, footer }: FinderActions & {
  rows: StopRow[];
  base: StationCardData | null;
  trip: TripPreferences;
  sort: SortBy;
  pinned?: string;
  count: number;
  more: () => void;
  map: boolean;
  local: boolean;
  showAll: () => void;
  recenter?: () => void;
  prefs: Preferences;
  clear: () => void;
  footer: React.ReactNode;
}) {
  const selected = pinned ? rows.find(row => row.site.id === pinned) : null;
  const visible = selected ? [selected, ...rows.filter(row => row !== selected)] : rows;
  const n = rows.length;
  const caption = sort === "value"
    ? "Best value uses your limits and any extra fuel you’ve entered."
    : sort === "distance" ? "Closest stations first." : "Lowest price per litre after offers.";
  return (
    <section className="sl-results" aria-label="Station prices">
      <div className="sl-heading">
        <h2>{n.toLocaleString("en-AU")} {n === 1 ? "station" : "stations"}{map && " in view"}</h2>
        <button type="button" onClick={limits} aria-haspopup="dialog">
          <SlidersHorizontal size={16} /> Detour limits
        </button>
      </div>
      <p className="sl-hint">
        {caption} {prefs.litres} L fills shown before travel.
        {base ? <> Straight-line distances from {base.name}.</> : " Set a usual stop with this fuel to compare savings and distances."}
      </p>
      {local && (
        <button className="sl-area" type="button" onClick={showAll}>Within 5 km · Show all Queensland</button>
      )}
      <div className="sl-rows" key={sort + (pinned ?? "")}>
        {visible.slice(0, count).map(row => (
          <RowButton key={row.site.id} row={row}
            followed={trip.following.includes(row.site.id)}
            usual={row.site.id === prefs.primary} pinned={pinned === row.site.id}
            open={open} follow={follow} />
        ))}
        {!n && (
          <div className="st-empty" role="status">
            <p>{map ? "No matching stations in this area." : "No matching stations."}</p>
            <button type="button" onClick={recenter ?? clear}>{recenter ? "Return to stations" : "Show all stations"}</button>
          </div>
        )}
        {n > count && <button className="sl-more" type="button" onClick={more}>Show more stations</button>}
      </div>
      <p className="sl-legend"><Bookmark size={15} /> Follow stations here. This won’t change your usual stop or alerts.</p>
      {footer}
    </section>
  );
}

function DetourForm({ site, base, trip, onTrip, cancel }: TripControls & {
  site: StationCardData; base: StationCardData; cancel: () => void;
}) {
  const key = base.id + ":" + site.id;
  const saved = trip.detours[key];
  return (
    <form className="sl-form" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const extraKm = numberField(data, "km");
      const extraMinutes = numberField(data, "minutes");
      const detours = { ...trip.detours };
      if (extraKm === null && extraMinutes === null) delete detours[key];
      else detours[key] = { extraKm, extraMinutes };
      onTrip({ ...trip, detours, consumption: numberField(data, "consumption") });
      cancel();
    }}>
      <p>Enter the extra travel for the whole trip compared with stopping at {base.name}. Leave unknowns blank.</p>
      <label>Extra kilometres
        <input type="number" name="km" min="0" max="1000" step="0.1" inputMode="decimal"
          placeholder="Optional" defaultValue={saved?.extraKm ?? ""} />
      </label>
      <label>Extra minutes
        <input type="number" name="minutes" min="0" max="1440" inputMode="numeric"
          placeholder="Optional" defaultValue={saved?.extraMinutes ?? ""} />
      </label>
      <label>Fuel use (L/100 km)
        <input type="number" name="consumption" min="0.1" max="100" step="0.1" inputMode="decimal"
          placeholder="Optional" defaultValue={trip.consumption ?? ""} />
      </label>
      <p>Fuel use applies to all stops. Clear both travel fields to remove this detour.</p>
      <div className="sl-actions">
        <button type="button" className="sl-soft" onClick={cancel}>Cancel</button>
        <button type="submit" className="st-primary">Save detour</button>
      </div>
    </form>
  );
}

function StopDetail({ row, base, trip, onTrip, follow, limits, prefs, footer, setFavourite, onFuel, close }: TripControls &
  Pick<StationProps, "prefs" | "footer" | "setFavourite" | "onFuel"> &
  Pick<FinderActions, "follow" | "limits"> & {
    row: StopRow; base: StationCardData | null; close: () => void;
  }) {
  const [edit, setEdit] = useState(false);
  const { site, stop } = row;
  const { deal } = site;
  const extra = stop && travelCost(stop, trip);
  const usual = site.id === prefs.primary;
  const followed = trip.following.includes(site.id);
  const saving = stop?.saving;
  const comparison = saving == null ? "" : saving > 0 ? "Save " + money(saving)
    : saving < 0 ? money(-saving) + " more" : "Same cost";
  const limit = stop && (trip.maxMinutes !== null && stop.extraMinutes === null
    ? "Add minutes to check your time limit."
    : trip.maxMinutes !== null && stop.extraMinutes !== null && stop.extraMinutes > trip.maxMinutes
      ? "Above your time limit."
      : stop.extraKm && extra === null ? "Add fuel use to include the detour."
      : meetsLimits(stop, trip, prefs) ? "Meets your limits." : "No saving above your minimum.");
  return (
    <StationDialog title={edit ? "Your extra travel" : site.name} close={close}>
      {edit && base ? (
        <DetourForm site={site} base={base} trip={trip} onTrip={onTrip} cancel={() => setEdit(false)} />
      ) : (
        <div className="sl-details">
          <div className="sl-location">
            <Brand site={site} />
            <p>{site.address || site.suburb}</p>
            <button type="button" aria-pressed={followed} onClick={() => follow(site.id)} className="sl-follow">
              <Bookmark size={16} fill={followed ? "currentColor" : "none"} /> {followed ? "Following" : "Follow"}
            </button>
          </div>
          {stop && deal ? (
            <>
              <div className="sl-total">
                <span>{fuelName[prefs.grade]} · {prefs.litres} L</span>
                <b>{money(stop.total + (extra ?? 0))}</b>
                <span>{extra !== null && base?.id !== site.id ? "Fill plus extra fuel" : "Fill before travel"}</span>
              </div>
              <dl className="sl-costs">
                <dt>Pump price</dt><dd>{(site.tenths! / 10).toFixed(1)}¢/L</dd>
                {deal.offer && <>
                  <dt>{deal.offer}</dt><dd>−{deal.discount}¢/L</dd>
                  <dt>Your price</dt><dd>{cardPrice(site)}/L</dd>
                </>}
                <dt>Fill cost</dt><dd>{money(stop.total)}</dd>
                {site.id !== base?.id && <>
                  {stop.extraKm !== null && <><dt>Extra distance</dt><dd>{stop.extraKm} km</dd></>}
                  {stop.extraMinutes !== null && <><dt>Extra time</dt><dd>{stop.extraMinutes} min</dd></>}
                  {extra !== null && <><dt>Extra fuel</dt><dd>{money(extra)}</dd></>}
                </>}
              </dl>
              {deal.offer && <p className="sl-small">{deal.isLock
                ? "Use your active Fuel Lock in the 7-Eleven app."
                : deal.offer === "Origin + Woolworths"
                  ? "Use your Origin offer and eligible Woolworths fuel voucher."
                  : offers.find(item => item.name === deal.offer)?.description}</p>}
              {base && site.id !== base.id && (
                <>
                  <div className="sl-compare" role="status">
                    {saving !== null ? (
                      <><strong>{comparison} {extra === null ? "before travel" : "after extra fuel"}</strong> vs {base.name}. {limit}</>
                    ) : <>No price for this fuel at {base.name}.</>}
                    {extra !== null && <p>Extra fuel uses this station’s price after offers. Excludes tolls and the cost of your time.</p>}
                  </div>
                  <div className="sl-actions">
                    <button className="sl-soft" type="button" onClick={() => setEdit(true)}>
                      {stop.extraKm === null && stop.extraMinutes === null ? "Add detour" : "Edit detour"}
                    </button>
                    <button className="sl-soft" type="button" onClick={limits}>Detour limits</button>
                  </div>
                </>
              )}
              {usual && <p className="sl-small">This is your usual stop for comparing prices.</p>}
              {!prefs.primary && <p className="sl-small">Choose a usual stop to compare savings and extra travel.</p>}
            </>
          ) : <p className="sl-compare">{fuelName[prefs.grade]} · {cardPrice(site)}</p>}
          {site.reportedAt !== null && <p className="sl-small">Reported {brisbaneTime.format(site.reportedAt)} AEST. Check the pump before filling.</p>}
          <div className="sl-actions">
          {onFuel && stop && <button type="button" className="st-primary" onClick={() => {
            close();
            onFuel(site.id);
          }}><Fuel size={16} /> Log a fill here</button>}
          <a className="sl-directions" href={"https://www.google.com/maps/dir/?api=1&destination=" + site.lat + "," + site.lng}
            target="_blank" rel="noopener noreferrer"><Navigation size={16} /> Directions</a>
          </div>
          <button type="button" className="sl-soft" aria-pressed={usual} onClick={() => {
            setFavourite(usual ? null : site.id);
            close();
          }}>
            <Star size={17} fill={usual ? "currentColor" : "none"} />
            {usual ? "Remove favourite" : "Set as my usual stop"}
          </button>
          {footer}
        </div>
      )}
    </StationDialog>
  );
}

function StationFinder(props: StationProps) {
  const { board, prefs, date, focusStation, query, setQuery } = props;
  const [localTrip, setLocalTrip] = useState(props.trip ?? defaultTrip);
  const [detail, setDetail] = useState(focusStation);
  const [pinned, setPinned] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [listOnly, setListOnly] = useState(false);
  const [wide, setWide] = useState(false);
  const [following, setFollowing] = useState(false);
  const [sort, setSort] = useState<SortBy>("value");
  const [count, setCount] = useState(20);
  const [showLimits, setShowLimits] = useState(false);
  const [undo, setUndo] = useState<{ id: string | null }>();
  const trip = props.onTrip ? props.trip ?? defaultTrip : localTrip;
  const onTrip = props.onTrip ?? setLocalTrip;
  const onFailure = useCallback(() => { setPinned(undefined); setFailed(true); }, []);
  const onPin = useCallback((id?: string) => setPinned(prev => prev === id ? undefined : id), []);
  useEffect(() => {
    if (focusStation) setDetail(focusStation);
  }, [focusStation]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(undefined), 6000);
    return () => clearTimeout(timer);
  }, [undo]);
  const cards = useMemo(() => stationCards(board.sites ?? [], prefs, date), [board.sites, prefs, date]);
  const base = cards.find(site => site.id === prefs.primary) ?? null;
  const sites = useMemo(() => {
    const matches = stationSearch(query);
    return cards.filter(site => (!following || trip.following.includes(site.id)) && matches(site));
  }, [cards, query, following, trip.following]);
  const entries = useMemo(() => {
    const results = new Map<string, StopRow>();
    for (const site of cards) results.set(site.id, { site, stop: compareStop(site, base, prefs, date, trip) });
    return results;
  }, [cards, base, prefs, date, trip]);
  const ordered = useMemo(() => {
    const rows = sites.map(site => entries.get(site.id)!);
    if (!base) return rows;
    if (sort === "distance") rows.sort((a, b) => (a.site.fromPrimary ?? Infinity) - (b.site.fromPrimary ?? Infinity));
    if (sort === "value") rows.sort((a, b) => a.stop && b.stop
      ? valueOrder(a.stop, b.stop, base.id, trip, prefs)
      : Number(!!b.stop) - Number(!!a.stop));
    return rows;
  }, [sites, sort, entries, base, trip, prefs]);
  const rankedSites = useMemo(() => ordered.map(row => row.site), [ordered]);

  function reset() {
    setPinned(undefined);
    setCount(20);
    setWide(false);
  }
  function search(text: string) {
    setQuery(text);
    reset();
  }
  function clear() {
    search("");
    setFollowing(false);
  }
  function follow(id: string) {
    onTrip({ ...trip, following: trip.following.includes(id)
      ? trip.following.filter(i => i !== id) : [...trip.following, id] });
  }
  const actions = { open: setDetail, follow, limits: () => setShowLimits(true) };
  const selected = detail && entries.get(detail);
  const isMap = !failed && !listOnly;
  function results(view?: Viewport, recenter?: () => void) {
    const ids = view && new Set(view.pins.map(pin => pin.site.id));
    const local = !!base && !ids && !wide && !following && !query.trim();
    const rows = ids ? ordered.filter(row => ids.has(row.site.id)) :
      local ? ordered.filter(row => (row.site.fromPrimary ?? Infinity) <= 5) : ordered;
    return (
      <StopResults {...actions} rows={rows} base={base} trip={trip} sort={base ? sort : "price"} count={count}
        more={() => setCount(n => n + 20)} pinned={pinned} prefs={prefs}
        map={!!view} local={local} showAll={() => setWide(true)} recenter={recenter} clear={clear}
        footer={!selected ? props.footer : null} />
    );
  }
  return (
    <div className="st-finder">
      <div className="sl-tools">
        <div className="sl-lookup">
        <div className="st-query">
          <Search size={18} aria-hidden />
          <input type="search" placeholder="Station or suburb" aria-label="Search for a station"
            value={query} maxLength={80} onChange={e => search(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && sites.length === 1) {
                setDetail(sites[0].id);
                e.currentTarget.blur();
              }
            }} />
          {query && <button type="button" aria-label="Clear search" onClick={() => search("")}><X size={17}/></button>}
        </div>
        {props.gradePicker}
        </div>
        <div role="group" aria-label="Station filter" className="sl-segment">
          <button type="button" aria-pressed={!following} onClick={() => { setFollowing(false); reset(); }}>All</button>
          <button type="button" aria-pressed={following} onClick={() => { setFollowing(true); reset(); }}>Following</button>
        </div>
        <label className="sl-sort">
          <ListFilter size={17} />
          <span>{sortNames[base ? sort : "price"]}</span>
          <ChevronDown size={15} />
          <select aria-label="Sort stations" value={base ? sort : "price"} onChange={e => {
            setSort(e.target.value as SortBy);
            setPinned(undefined);
            setCount(20);
          }}>
            <option value="value" disabled={!base}>Best value</option>
            <option value="price">Lowest price</option>
            <option value="distance" disabled={!base}>Distance</option>
          </select>
        </label>
        <button className="sl-switch" type="button" onClick={() => {
          setFailed(false);
          setListOnly(isMap);
          reset();
        }}>
          {isMap ? <><List size={17} /> List</> : <><MapIcon size={17} /> Map</>}
        </button>
      </div>
      {undo && <div className="sl-status" role="status">
        <span>{prefs.primary ? "Usual stop saved" : "Favourite removed"}</span>
        <button type="button" onClick={() => { props.setFavourite(undo.id); setUndo(undefined); }}>Undo</button>
      </div>}
      {failed && <div className="sl-status" role="status">
        <span>Map unavailable. {props.geoKey && "Check your Geoapify key in Settings. "}Showing the station list.</span>
        <button type="button" onClick={() => setFailed(false)}>Retry map</button>
      </div>}
      {!sites.length ? (
        <div className="st-empty sl-none" role="status">
          <MapPin size={24} />
          <p>{following && !trip.following.length ? "Select the bookmark on a station to follow it here." :
            "No matching stations for " + fuelName[board.grade] + "."}</p>
          <button type="button" onClick={clear}>Show all stations</button>
        </div>
      ) : isMap ? (
        <div className="sl-layout">
          <StationMap key={props.geoKey ? "geo" : "open"} camera={props.camera} sites={rankedSites}
            grade={board.grade} filter={(following ? "following:" : "") + query.trim()}
            selected={sites.find(s => s.id === (base?.id ?? board.selected?.id))} pinnedId={pinned}
            onPin={onPin} geoKey={props.geoKey} onFailure={onFailure}>
            {results}
          </StationMap>
        </div>
      ) : results()}
      {selected && <StopDetail key={selected.site.id} row={selected} trip={trip} onTrip={onTrip} base={base}
        follow={follow} limits={actions.limits} prefs={prefs} footer={props.footer} onFuel={props.onFuel}
        setFavourite={id => { setUndo({ id: prefs.primary }); props.setFavourite(id); }}
        close={() => setDetail(undefined)} />}
      {showLimits && <TripDialog trip={trip} onTrip={onTrip} minimum={prefs.minimum} close={() => setShowLimits(false)} />}
    </div>
  );
}
