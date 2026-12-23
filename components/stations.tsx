import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Clock3,
  Eye,
  Fuel,
  Heart,
  LayoutDashboard,
  List,
  LocateFixed,
  Map as MapIcon,
  Minus,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Map as StreetMap } from "maplibre-gl";
import type { Board, MapSite } from "../lib/board";
import { stationSearch } from "../lib/station-search";
import "maplibre-gl/dist/maplibre-gl.css";
import "./stations.css";

type StationProps = {
  board: Board;
  favourites: string[];
  primary: string;
  choose: (id: string) => void;
  toggle: (id: string) => void;
  makePrimary: (id: string) => void;
  geoKey: string;
  initialSearch?: string;
};
type Pin = { site: MapSite; x: number; y: number; dot: boolean };

const point = (site: MapSite): [number, number] => [site.lng, site.lat];
const price = ({ tenths, reportedAt }: MapSite) =>
  tenths === null
    ? reportedAt === null
      ? "No report"
      : "Out of stock"
    : (tenths / 10).toFixed(1) + "¢";

// Place selected and saved stations first. Keep nearby stations visible as dots
// until there is enough room to show their full price without obscuring others.
function placePins(map: StreetMap, ordered: MapSite[]) {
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

type MapProps = Pick<StationProps, "geoKey" | "choose" | "favourites"> & {
  sites: MapSite[];
  selected?: MapSite;
  filter: string;
  onFailure: () => void;
};

function StationMap({ sites, selected, filter, favourites, choose, geoKey, onFailure }: MapProps) {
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
    const saved = new Set(favourites);
    const rank = (s: MapSite) => (s.id === selected?.id ? 0 : saved.has(s.id) ? 1 : 2);
    const ordered = [...sites].sort(
      (a, b) => rank(a) - rank(b) || (a.tenths ?? Infinity) - (b.tenths ?? Infinity),
    );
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
  }, [map, filter, favourites, selected, sites]);

  return (
    <div className="st-map" role="group" aria-label="Brisbane fuel stations">
      <div className="st-map-host" ref={host} />
      {pins.map(({ site, x, y, dot }) => {
        const saved = favourites.includes(site.id);
        const active = site.id === selected?.id;
        return (
          <button
            key={site.id}
            type="button"
            className={dot ? "st-pin st-dot" : "st-pin"}
            data-saved={saved}
            aria-pressed={active}
            aria-label={[site.name, price(site), saved ? "favourite" : ""]
              .filter(Boolean)
              .join(", ")}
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
                  {saved && <Heart size={12} fill="currentColor" />}
                  {site.tenths === null ? "—" : price(site)}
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

function StationCard({
  site,
  board,
  favourites,
  primary,
  toggle,
  makePrimary,
}: StationProps & { site: MapSite }) {
  const saved = favourites.includes(site.id);
  const isPrimary = primary === site.id;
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
  return (
    <section className="st-detail" aria-live="polite">
      <div className="st-heading">
        <span className="st-logo">
          <Fuel size={21} />
        </span>
        <div>
          <h2>{site.name}</h2>
          <p>{site.address}</p>
        </div>
        {site.tenths !== null && (
          <div className="st-amount">
            {price(site)}
            <small>{board.grade} · per litre</small>
          </div>
        )}
      </div>
      {site.tenths === null ? (
        <p className="st-availability">
          {board.grade} · {price(site)}
        </p>
      ) : (
        action && (
          <p className="st-outlook" data-action={action}>
            <Trend size={15} />
            {action === "Fill up" ? "Fill up soon" : action} · 7-day outlook
          </p>
        )
      )}
      <div className="st-actions">
        <button
          type="button"
          aria-pressed={saved}
          aria-label={saved ? "Remove from favourites" : "Add to favourites"}
          onClick={() => toggle(site.id)}
        >
          <Heart size={16} fill={saved ? "currentColor" : "none"} />
          {saved ? "Saved" : "Save"}
        </button>
        <button type="button" disabled={isPrimary} onClick={() => makePrimary(site.id)}>
          {isPrimary ? <Check size={17} /> : <LayoutDashboard size={16} />}
          {isPrimary ? "Primary station" : "Use on dashboard"}
        </button>
      </div>
    </section>
  );
}

export function Stations(props: StationProps) {
  const { board, favourites, choose, geoKey } = props;
  const [query, setQuery] = useState(props.initialSearch ?? "");
  const [savedOnly, setSavedOnly] = useState(false);
  const [list, setList] = useState(false);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(15);
  const onFailure = useCallback(() => {
    setList(true);
    setFailed(true);
  }, []);
  const favouriteCount = board.sites?.filter((s) => favourites.includes(s.id)).length ?? 0;
  const sites = useMemo(() => {
    const matches = stationSearch(query);
    return (board.sites ?? [])
      .filter((s) => (!savedOnly || favourites.includes(s.id)) && matches(s))
      .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.name.localeCompare(b.name));
  }, [board.sites, favourites, query, savedOnly]);
  const selected = sites.find((s) => s.id === board.selected?.id);
  const filter = (savedOnly ? "saved:" : "") + query.trim();
  function reset() {
    setQuery("");
    setSavedOnly(false);
    setLimit(15);
  }
  return (
    <div className="st-tab">
      <label className="st-query">
        <Search size={18} />
        <input
          type="search"
          placeholder="Station, suburb or postcode"
          aria-label="Search for a station"
          maxLength={80}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(15);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && sites.length === 1) {
              choose(sites[0].id);
              e.currentTarget.blur();
            }
          }}
        />
      </label>
      <div className="st-controls">
        <button
          type="button"
          aria-pressed={!savedOnly}
          onClick={() => {
            setSavedOnly(false);
            setLimit(15);
          }}
        >
          All stations
        </button>
        <button
          type="button"
          aria-pressed={savedOnly}
          onClick={() => {
            setSavedOnly(true);
            setLimit(15);
          }}
        >
          <Heart size={15} />
          Favourites {favouriteCount}
        </button>
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setList(!list);
          }}
        >
          {list ? (
            <>
              <MapIcon size={16} />
              Map
            </>
          ) : (
            <>
              <List size={16} />
              List
            </>
          )}
        </button>
      </div>
      {!sites.length ? (
        <div className="st-empty" role="status">
          <p>
            {savedOnly && !favouriteCount
              ? "No saved stations for " + board.grade + "."
              : "No matching stations."}
          </p>
          <button type="button" onClick={reset}>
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
          {!list && (
            <StationMap
              key={geoKey ? "geo" : "open"}
              sites={sites}
              filter={filter}
              selected={selected}
              choose={choose}
              geoKey={geoKey}
              favourites={favourites}
              onFailure={onFailure}
            />
          )}
          {!list && !selected && sites.length === 1 && (
            <button type="button" className="st-single" onClick={() => choose(sites[0].id)}>
              Select {sites[0].name}
            </button>
          )}
          {selected && <StationCard {...props} site={selected} />}
          {list && (
            <section className="st-list" aria-label="Station results">
              {sites.slice(0, limit).map((site) => (
                <button
                  type="button"
                  key={site.id}
                  className="st-row"
                  aria-pressed={site.id === selected?.id}
                  onClick={() => {
                    choose(site.id);
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                >
                  <span>
                    <strong>{site.name}</strong>
                    <small>{site.address}</small>
                  </span>
                  {favourites.includes(site.id) && (
                    <Heart size={14} fill="currentColor" aria-label="Favourite" />
                  )}
                  <strong>{price(site)}</strong>
                </button>
              ))}
              {sites.length > limit && (
                <button type="button" className="st-more" onClick={() => setLimit(limit + 15)}>
                  Show more ({sites.length - limit} remaining)
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
