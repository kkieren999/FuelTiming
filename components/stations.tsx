import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Clock3,
  Eye,
  Fuel,
  ChevronDown,
  LayoutDashboard,
  LocateFixed,
  Minus,
  Plus,
  Search,
  X,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Map as StreetMap } from "maplibre-gl";
import type { Board, MapSite } from "../lib/board";
import { isLockActive, offers } from "../lib/discounts";
import { cost, money } from "../lib/replay";
import type { Preferences } from "../lib/demo-preferences";
import {
  brandLogo,
  cardPrice,
  offerName,
  stationCards,
  stationTitle,
  stationInitials,
  type StationCardData,
} from "../lib/station-cards";
import { layoutStations } from "../lib/station-viewport";
import { StationSheet } from "./station-sheet";
import { DiscountOptions } from "./demo-settings";
import "maplibre-gl/dist/maplibre-gl.css";
import "./stations.css";

export type StationCamera = { center: [number, number]; zoom: number; filter: string };
type StationProps = {
  camera: React.RefObject<StationCamera | null>;
  board: Board;
  prefs: Preferences;
  date: string;
  update: (changes: Partial<Preferences>) => void;
  openWallet: () => void;
  focusStation?: string;
  choose: (id: string) => void;
  makePrimary: (id: string) => void;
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
  if (!filtered || sites.length === 1) {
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
    { padding: { top: 52, right: 99, bottom: 40, left: 45 }, maxZoom: 14, duration: 350 },
  );
}

type MapProps = Pick<StationProps, "geoKey" | "camera"> & {
  sites: StationCardData[];
  selected?: StationCardData;
  filter: string;
  pinnedId?: string;
  onPin: (id: string | undefined) => void;
  sheetOpen: boolean;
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
  function toggle(id: string) {
    onPin(id === pinnedId ? undefined : id);
  }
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
                  onClick={() => toggle(site.id)}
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
          onClick={() => toggle(site.id)}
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
  filter,
  onPin,
  geoKey,
  pinnedId,
  sheetOpen,
  onFailure,
  children,
}: MapProps) {
  const host = useRef<HTMLDivElement>(null);
  const initial = useRef(selected ?? sites[0]);
  const [map, setMap] = useState<StreetMap>();
  const [viewport, setViewport] = useState<Viewport>();
  const [loaded, setLoaded] = useState(false);
  const lastFilter = useRef<string | null>(null);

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
      instance = new maplibre.Map({
        container: host.current,
        center: saved?.center ?? point(initial.current),
        zoom: saved?.zoom ?? 11.45,
        minZoom: 8,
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
      const next = layoutStations(
        sites,
        (site) => map.project(point(site)),
        clientWidth,
        clientHeight,
        pinnedId,
      );
      setViewport(next);
      // A pin preview belongs to this view. Panning away returns to the cheapest card.
      if (
        pinnedId &&
        clientWidth &&
        clientHeight &&
        !next.pins.some(({ site }) => site.id === pinnedId)
      ) {
        onPin(undefined);
      }
    };
    const remember = () => {
      camera.current = { center: map.getCenter().toArray(), zoom: map.getZoom(), filter };
      redraw();
    };
    // A price refresh, discount or pin selection must not move the camera.
    if (lastFilter.current !== filter) {
      positionMap(map, sites, selected, !!filter);
      lastFilter.current = filter;
    }
    map.on("move", redraw);
    map.on("moveend", remember);
    map.on("resize", redraw);
    redraw();
    return () => {
      map.off("move", redraw);
      map.off("moveend", remember);
      map.off("resize", redraw);
    };
  }, [map, loaded, filter, selected, sites, camera, pinnedId, onPin]);

  const recenter = () => {
    if (map) positionMap(map, sites, selected, !!filter);
  };
  return (
    <div className="st-stage">
      <div
        className="st-map"
        inert={sheetOpen}
        role="group"
        aria-label="Brisbane fuel stations"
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
        </div>
      </div>
      {children(viewport, recenter)}
    </div>
  );
}

function Brand({
  site,
  rank,
  pin = false,
}: {
  site: StationCardData;
  rank?: number;
  pin?: boolean;
}) {
  const src = brandLogo(site);
  const [failed, setFailed] = useState(false);
  return (
    <span className={pin ? "st-pin-logo" : "st-logo"} aria-hidden>
      {!src ? (
        <span className="st-initials">{stationInitials(site)}</span>
      ) : !failed ? (
        <img
          src={src}
          draggable={false}
          alt=""
          width={36}
          height={36}
          onError={() => setFailed(true)}
        />
      ) : (
        <Fuel size={pin ? 16 : 22} />
      )}
      {rank && <b>{rank}</b>}
    </span>
  );
}

type CardProps = Pick<StationProps, "board" | "prefs" | "makePrimary"> & {
  site: StationCardData;
  expanded: boolean;
  rank?: number;
  onOpen: (id: string) => void;
  inactive: boolean;
  featured: boolean;
};

const StationCard = memo(function StationCard({
  site,
  board,
  prefs,
  makePrimary,
  expanded,
  rank,
  onOpen,
  inactive,
  featured,
}: CardProps) {
  const primary = prefs.primary === site.id;
  const { deal, fromPrimary } = site;
  const { name, location } = stationTitle(site);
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
    <article className="st-card" inert={inactive} data-rank={rank} id={"station-" + site.id}>
      <button
        type="button"
        className="st-row"
        aria-expanded={expanded}
        onClick={() => onOpen(site.id)}
        aria-label={[
          rank && "Rank " + rank,
          site.name,
          cardPrice(site),
          deal?.offer && deal.offer + " minus " + deal.discount + " cents per litre",
          primary && "Primary station",
          featured && deal && prefs.litres + " litre fill " + money(deal.total),
        ]
          .filter(Boolean)
          .join(", ")}
      >
        <Brand site={site} rank={rank} />
        <span className="st-identity">
          <strong>{name}</strong>
          <small>
            {location}
            {primary
              ? " · Primary"
              : fromPrimary != null && (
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
        {featured && !expanded && deal && (
          <span className="st-fill">
            <span>
              {prefs.litres} L fill <strong>{money(deal.total)}</strong>
            </span>
            {deal.offer && <b>Save {money(cost(deal.discount, prefs.litres))}</b>}
            <ChevronDown size={16} aria-hidden />
          </span>
        )}
      </button>
      {expanded && (
        <div className="st-detail">
          <p>{site.address}</p>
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
            disabled={primary}
            onClick={() => makePrimary(site.id)}
          >
            {primary ? <Check size={17} /> : <LayoutDashboard size={16} />}
            {primary ? "Primary station" : "Use on dashboard"}
          </button>
        </div>
      )}
    </article>
  );
});

function MyDiscounts({
  prefs,
  date,
  update,
  openWallet,
  onShow,
}: Pick<StationProps, "prefs" | "date" | "update" | "openWallet"> & { onShow?: () => void }) {
  const lockActive = isLockActive(prefs.lock, prefs.grade, date);
  return (
    <details
      className="st-discounts"
      onToggle={(e) => {
        if (e.currentTarget.open) onShow?.();
      }}
    >
      <summary>
        My discounts
        <span>{prefs.enabled.length + Number(lockActive)}</span>
        <ChevronDown size={15} aria-hidden />
      </summary>
      <div>
        <p>Only enable offers you can use. Check that the station accepts your offer.</p>
        <DiscountOptions prefs={prefs} update={update} compact />
        <button type="button" onClick={openWallet}>
          {lockActive && prefs.lock
            ? "Fuel Lock · " + prefs.lock.price.toFixed(1) + "¢/L"
            : "Manage Fuel Lock in Wallet"}
        </button>
      </div>
    </details>
  );
}

const pageSize = 15;

export function Stations(props: StationProps) {
  const { board, prefs, choose, geoKey, date, focusStation, query, setQuery } = props;
  // A map preview is separate from opening details or changing the dashboard station.
  const [pinnedId, setPinnedId] = useState<string>();
  const [expanded, setExpanded] = useState(focusStation);
  const [sheetOpen, setSheetOpen] = useState(!!focusStation);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const onFailure = useCallback(() => {
    setPinnedId(undefined);
    setFailed(true);
  }, []);
  const showSheet = useCallback((open: boolean) => {
    setSheetOpen(open);
    if (!open) setExpanded(undefined);
  }, []);
  const sites = useMemo(
    () => stationCards(board.sites ?? [], prefs, date, query),
    [board.sites, prefs, date, query],
  );
  const selected = sites.find((s) => s.id === board.selected?.id);
  function search(value: string) {
    setQuery(value);
    setPinnedId(undefined);
    showSheet(false);
    setLimit(pageSize);
  }
  function inspect(id: string) {
    setExpanded(id);
    if (!failed) showSheet(true);
    choose(id);
  }
  function toggleCard(id: string) {
    if (expanded === id) setExpanded(undefined);
    else inspect(id);
  }
  function renderCard(site: StationCardData, rank?: number, featured = false) {
    return (
      <StationCard
        key={site.id}
        board={board}
        prefs={prefs}
        makePrimary={props.makePrimary}
        rank={rank}
        site={site}
        featured={featured}
        inactive={!failed && !sheetOpen && !featured}
        expanded={expanded === site.id}
        onOpen={toggleCard}
      />
    );
  }
  const notes = (
    <>
      <p className="st-notice">
        Prices in ¢/L include enabled offers where applicable. Check eligibility at the station.
        Distances are straight lines from your primary station.
      </p>
      {props.footer}
    </>
  );
  function results(view: Viewport | undefined, recenter: () => void) {
    const pins = view?.pins ?? [];
    const pinned = pinnedId ? pins.find(({ site }) => site.id === pinnedId) : undefined;
    // Promote the card only. Its real price rank and the map's five best prices stay intact.
    const cards = pinned ? [pinned, ...pins.filter((pin) => pin !== pinned)] : pins;
    return (
      <StationSheet
        open={sheetOpen}
        setOpen={showSheet}
        expandedId={expanded}
        clearSelection={
          pinned
            ? () => {
                setPinnedId(undefined);
                setExpanded(undefined);
              }
            : undefined
        }
        count={cards.length}
        discounts={<MyDiscounts {...props} onShow={() => showSheet(true)} />}
      >
        {view &&
          (cards.length ? (
            <section
              className="st-list"
              aria-label={
                pinned
                  ? "Selected station followed by stations in price order"
                  : "Stations sorted by price, lowest first"
              }
            >
              {cards.map(({ site, rank }, index) =>
                renderCard(site, rank ?? undefined, index === 0),
              )}
            </section>
          ) : (
            <div className="st-empty" role="status">
              <p>No matching stations in view.</p>
              <button
                type="button"
                onClick={() => {
                  showSheet(false);
                  recenter();
                }}
              >
                Return to stations
              </button>
            </div>
          ))}
        <div inert={!sheetOpen} className="st-sheet-notes">
          {notes}
        </div>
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
            placeholder="Station or suburb"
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
          <p>No matching stations for {board.grade}.</p>
          <button type="button" onClick={() => search("")}>
            Show all stations
          </button>
        </div>
      ) : failed ? (
        <>
          <div className="st-empty">
            <p className="st-notice" role="status">
              Map unavailable. {geoKey && "Check your Geoapify key in Settings. "}Showing all
              matching stations.
            </p>
            <button type="button" onClick={() => setFailed(false)}>
              Retry map
            </button>
          </div>
          <div className="st-results-head">
            <h1>All matches</h1>
            <MyDiscounts {...props} />
          </div>
          <section className="st-list" aria-label="All matching stations">
            {sites.slice(0, limit).map((site) => renderCard(site))}
            {sites.length > limit && (
              <button type="button" className="st-more" onClick={() => setLimit(limit + pageSize)}>
                Show more ({sites.length - limit} remaining)
              </button>
            )}
          </section>
          {notes}
        </>
      ) : (
        <StationMap
          key={geoKey ? "geo" : "open"}
          camera={props.camera}
          sites={sites}
          filter={query.trim()}
          selected={selected}
          pinnedId={pinnedId}
          sheetOpen={sheetOpen}
          onPin={setPinnedId}
          geoKey={geoKey}
          onFailure={onFailure}
        >
          {results}
        </StationMap>
      )}
    </div>
  );
}
