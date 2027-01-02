import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Clock3,
  Eye,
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
import type { Board, MapSite, PriceRow } from "../lib/board";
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
import "maplibre-gl/dist/maplibre-gl.css";
import "./stations.css";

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
    map.easeTo({ center: point(focused ?? sites[0]), zoom: filtered ? 14 : 11.45, duration: 350 });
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
      setViewport({ ...next, pins: displayPins(next.pins) });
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
          <PricePins pins={viewport.pins} map={map} pinnedId={pinnedId} onPin={onPin} />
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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="st-dialog"
      ref={dialog}
      aria-labelledby="st-dialog-title"
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="st-dialog-inner">
        <div className="st-dialog-head">
          <h2 id="st-dialog-title">{title}</h2>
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
