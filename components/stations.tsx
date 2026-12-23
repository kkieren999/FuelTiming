import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Clock3,
  Eye,
  Fuel,
  ChevronDown,
  LayoutDashboard,
  List,
  LocateFixed,
  Map as MapIcon,
  Minus,
  Plus,
  Search,
  Tag,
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
  type StationCardData,
} from "../lib/station-cards";
import { DiscountOptions } from "./demo-settings";
import "maplibre-gl/dist/maplibre-gl.css";
import "./stations.css";

type StationProps = {
  board: Board;
  prefs: Preferences;
  date: string;
  update: (changes: Partial<Preferences>) => void;
  openWallet: () => void;
  focusStation?: string;
  choose: (id: string) => void;
  makePrimary: (id: string) => void;
  geoKey: string;
  query: string;
  setQuery: (value: string) => void;
};
type Pin = { site: StationCardData; x: number; y: number; dot: boolean };

const point = (site: MapSite): [number, number] => [site.lng, site.lat];
// Prioritise the selected pin, then the cheapest available offers.
function placePins(map: StreetMap, ordered: StationCardData[]) {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const pins: Pin[] = [];
  for (const site of ordered) {
    const { x, y } = map.project(point(site));
    if (x < 7 || x > w - 7 || y < 7 || y > h - 30) continue;
    if (x > w - 59 && y < 158) continue;
    const dot =
      x < 41 ||
      x > w - 41 ||
      y < 46 ||
      (x > w - 98 && y < 195) ||
      pins.some((p) => !p.dot && Math.abs(x - p.x) < 82 && Math.abs(y - p.y) < 48);
    pins.push({ site, x, y, dot });
  }
  return pins;
}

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

type MapProps = Pick<StationProps, "geoKey" | "choose"> & {
  sites: StationCardData[];
  selected?: StationCardData;
  filter: string;
  onFailure: () => void;
};

function StationMap({ sites, selected, filter, choose, geoKey, onFailure }: MapProps) {
  const host = useRef<HTMLDivElement>(null);
  const initial = useRef(selected ?? sites[0]);
  const [map, setMap] = useState<StreetMap>();
  const [pins, setPins] = useState<Pin[]>([]);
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
      instance = new maplibre.Map({
        container: host.current,
        center: point(initial.current),
        zoom: 11.45,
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
  }, [geoKey, onFailure]);

  useEffect(() => {
    if (!map) return;
    const ordered = selected ? [selected, ...sites.filter((s) => s.id !== selected.id)] : sites;
    const redraw = () => setPins(placePins(map, ordered));
    if (lastFilter.current !== filter) {
      positionMap(map, sites, selected, !!filter);
      lastFilter.current = filter;
    }
    map.on("move", redraw);
    map.on("resize", redraw);
    redraw();
    return () => {
      map.off("move", redraw);
      map.off("resize", redraw);
    };
  }, [map, filter, selected, sites]);

  return (
    <div className="st-map" role="group" aria-label="Brisbane fuel stations">
      <div className="st-map-host" ref={host} />
      {pins.map(({ site, x, y, dot }) => {
        const active = site.id === selected?.id;
        return (
          <button
            key={site.id}
            type="button"
            className={dot ? "st-pin st-dot" : "st-pin"}
            aria-pressed={active}
            aria-label={[site.name, cardPrice(site), site.deal?.offer].filter(Boolean).join(", ")}
            style={{ left: x, top: y }}
            onClick={() => {
              if (dot && map)
                map.easeTo({
                  center: point(site),
                  zoom: Math.min(18, map.getZoom() + 1),
                  duration: 300,
                });
              choose(site.id);
            }}
          >
            <span>
              {!dot && (
                <>
                  {site.deal?.offer && <Tag size={12} aria-hidden />}
                  {site.deal ? cardPrice(site) : "—"}
                </>
              )}
            </span>
          </button>
        );
      })}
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
        <button
          type="button"
          aria-label="Recenter map"
          onClick={() => map && positionMap(map, sites, selected, !selected)}
        >
          <LocateFixed size={18} />
        </button>
      </div>
    </div>
  );
}

function Brand({ site }: { site: StationCardData }) {
  const src = brandLogo(site);
  const [failed, setFailed] = useState(false);
  return (
    <span className="st-logo" aria-hidden>
      {src && !failed ? (
        <img src={src} alt="" width={36} height={36} onError={() => setFailed(true)} />
      ) : (
        <Fuel size={22} />
      )}
    </span>
  );
}

type CardProps = Pick<StationProps, "board" | "prefs" | "makePrimary"> & {
  site: StationCardData;
  expanded: boolean;
  onOpen?: () => void;
};

function StationCard({ site, board, prefs, makePrimary, expanded, onOpen }: CardProps) {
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
  const summary = (
    <>
      <Brand site={site} />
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
    </>
  );
  return (
    <article className="st-card" id={"station-" + site.id}>
      {onOpen ? (
        <button
          type="button"
          className="st-row"
          aria-expanded={expanded}
          onClick={onOpen}
          aria-label={[
            site.name,
            cardPrice(site),
            deal?.offer && deal.offer + " minus " + deal.discount + " cents per litre",
            primary && "Primary station",
          ]
            .filter(Boolean)
            .join(", ")}
        >
          {summary}
        </button>
      ) : (
        <div className="st-row">{summary}</div>
      )}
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
}

function MyDiscounts({
  prefs,
  date,
  update,
  openWallet,
}: Pick<StationProps, "prefs" | "date" | "update" | "openWallet">) {
  const lockActive = isLockActive(prefs.lock, prefs.grade, date);
  return (
    <details className="st-discounts">
      <summary>
        My discounts <ChevronDown size={15} />
        <span>{prefs.enabled.length + Number(lockActive)} enabled</span>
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
  const [expanded, setExpanded] = useState(focusStation);
  const [list, setList] = useState(true);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const onFailure = useCallback(() => {
    setList(true);
    setFailed(true);
  }, []);
  const sites = useMemo(
    () => stationCards(board.sites ?? [], prefs, date, query),
    [board.sites, prefs, date, query],
  );
  const selected = sites.find((s) => s.id === board.selected?.id);
  function search(value: string) {
    setQuery(value);
    setExpanded(undefined);
    setLimit(pageSize);
  }
  function inspect(id: string) {
    setExpanded(id);
    choose(id);
  }
  function changeView() {
    setFailed(false);
    if (!list && selected) {
      const i = sites.indexOf(selected);
      setLimit(Math.max(limit, i + 1));
      setExpanded(selected.id);
      requestAnimationFrame(() =>
        document.getElementById("station-" + selected.id)?.scrollIntoView({ block: "nearest" }),
      );
    }
    setList(!list);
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
        <button className="st-view" type="button" onClick={changeView}>
          {list ? (
            <>
              <MapIcon size={17} />
              Map
            </>
          ) : (
            <>
              <List size={17} />
              List
            </>
          )}
        </button>
      </div>
      <MyDiscounts {...props} />
      {!sites.length ? (
        <div className="st-empty" role="status">
          <p>No matching stations for {board.grade}.</p>
          <button type="button" onClick={() => search("")}>
            Show all stations
          </button>
        </div>
      ) : (
        <>
          {failed && (
            <p className="st-notice" role="status">
              Map unavailable. {geoKey && "Check your Geoapify key in Settings. "}Use the list to
              select a station.
            </p>
          )}
          {list ? (
            <section className="st-list" aria-label="Station results">
              {sites.slice(0, limit).map((site) => (
                <StationCard
                  key={site.id}
                  {...props}
                  site={site}
                  expanded={expanded === site.id}
                  onOpen={() => (expanded === site.id ? setExpanded(undefined) : inspect(site.id))}
                />
              ))}
              {sites.length > limit && (
                <button
                  type="button"
                  className="st-more"
                  onClick={() => setLimit(limit + pageSize)}
                >
                  Show more ({sites.length - limit} remaining)
                </button>
              )}
            </section>
          ) : (
            <>
              <StationMap
                key={geoKey ? "geo" : "open"}
                sites={sites}
                filter={query.trim()}
                selected={selected}
                choose={inspect}
                geoKey={geoKey}
                onFailure={onFailure}
              />
              {!selected && sites.length === 1 && (
                <button type="button" className="st-single" onClick={() => inspect(sites[0].id)}>
                  Select {sites[0].name}
                </button>
              )}
              {selected && <StationCard key={selected.id} {...props} site={selected} expanded />}
            </>
          )}
          <p className="st-notice">
            Prices include enabled offers where applicable. Check eligibility at the station.
            Distances are straight lines from your primary station.
          </p>
        </>
      )}
    </div>
  );
}
