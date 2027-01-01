import { publicLive, uiPath, pricesPath } from "../lib/public-deployment";
import { useEffect, useRef, useState } from "react";
import type { Filters, Prices } from "../lib/board";

export function usePrices(filters: Filters | null, dashboard = false) {
  const [result, setResult] = useState<{ url: string; body: Prices; expires?: number }>();
  const [busy, setBusy] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const url = filters
    ? pricesPath(new URLSearchParams({
        ...filters,
        ...(dashboard ? { dashboard: "1" } : {}),
        radius: String(filters.radius),
      }))
    : "";
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let active: AbortController | undefined;
    let expiry: number | undefined;
    let deadline = 0;
    let timer: number | undefined;
    let refreshMs = 60_000;
    async function load() {
      if (active || cancelled) return;
      setBusy(true);
      const start = Date.now();
      active = new AbortController();
      const limit = window.setTimeout(() => active?.abort(), 10_000);
      try {
        const result = await fetch(url, { cache: "no-store", signal: active.signal });
        const body: Prices = await result.json();
        if (cancelled) return;
        if (!result.ok && body.state === "ready") throw Error();
        window.clearTimeout(expiry);
        if (body.state === "ready") {
          refreshMs = body.timing?.stepSeconds === 10 ? 2500 : 60_000;
          deadline = start + body.validForMs;
          const hide = () =>
            setResult({ url, body: { state: "stale", checkedAt: body.checkedAt } });
          if (deadline <= Date.now()) return hide();
          expiry = window.setTimeout(hide, deadline - Date.now());
        }
        setResult({ url, body, expires: deadline });
      } catch {
        if (!cancelled) {
          window.clearTimeout(expiry);
          setResult({ url, body: { state: "unavailable" } });
        }
      } finally {
        window.clearTimeout(limit);
        active = undefined;
        if (!cancelled) {
          setBusy(false);
          window.clearTimeout(timer);
          timer = window.setTimeout(resume, refreshMs);
        }
      }
    }
    function resume() {
      if (document.hidden) return;
      if (deadline && Date.now() >= deadline) setResult({ url, body: { state: "stale" } });
      void load();
    }
    refresh.current = load;
    void load();

    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      cancelled = true;
      active?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [url]);
  // Keep controls mounted while changing station. Never reuse its old decision.
  const last = result?.body;
  const changing =
    dashboard &&
    result?.url !== url &&
    last?.state === "ready" &&
    (last.source === "demo" || (publicLive && last.source === "qld")) &&
    last.grade === filters?.grade &&
    (result?.expires ?? 0) > Date.now();
  const previous = changing ? last : undefined;
  return {
    previous,
    body: result?.url === url ? result.body : undefined,
    busy,
    reload: () => refresh.current(),
  };
}
