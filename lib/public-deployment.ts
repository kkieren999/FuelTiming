// Static GitHub Pages is a separate build; existing Next and private hosted modes are unchanged.
export const publicLive = process.env.NEXT_PUBLIC_FUELTIMING_PUBLIC_LIVE === "1";
export function uiPath(path: string): string {
  if (!publicLive || !path.startsWith("/") || path.startsWith("//")) return path;
  const [pathname, ...query] = path.split("?");
  const normalized = pathname === "/prices" || pathname === "/" ? "/" : pathname === "/replay" ? "/replay/" : pathname;
  return "/FuelTiming" + normalized + (query.length ? "?" + query.join("?") : "");
}
export function pricesPath(query: URLSearchParams): string {
  return (publicLive ? process.env.NEXT_PUBLIC_FUELTIMING_API_BASE || "" : "") + "/api/prices?" + query.toString();
}

export function performancePath(): string {
  return (publicLive ? process.env.NEXT_PUBLIC_FUELTIMING_API_BASE || "" : "") + "/api/performance";
}


export function livePushPath(): string {
  return (publicLive ? process.env.NEXT_PUBLIC_FUELTIMING_API_BASE || "" : "") + "/api/push";
}
