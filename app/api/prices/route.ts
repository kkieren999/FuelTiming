import { loadPhase6Replay } from "../../../server/phase6-replay";
import { phase6At } from "../../../lib/phase6";
import { isModelGrade } from "../../../lib/fuels";
import { readFileSync } from "node:fs";
import { parseFilters, project } from "../../../server/board";
import { database, dataPath, mode } from "../../../server/config";
import { readTiming } from "../../../server/ledger";
import { demoHistory } from "../../../server/demo-history";
import { readSnapshot } from "../../../server/store";
import type { Prices } from "../../../lib/board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(body: Prices, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, noarchive",
    },
  });
}

// This route has no upstream credentials, write operations or refresh triggers.
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const filter = parseFilters(params);
  if (!filter) return reply({ state: "invalid" }, 400);
  try {
    const source = mode();
    if (source === "off") return reply({ state: "off" });
    const snapshot = readSnapshot(database(source), source);
    const notice =
      source === "qld" && snapshot ? readFileSync(dataPath("qld-notices.txt"), "utf8").trim() : "";
    const dashboard = source === "demo" && params.get("dashboard") === "1";
    const board = project(snapshot, source, filter, Date.now(), notice, dashboard);
    if (board.state === "ready" && snapshot) {
      board.timing = readTiming(database(source), source, snapshot, filter.station, filter.grade);
      if (dashboard && board.selected && snapshot.simDay != null) {
        board.history = demoHistory(
          snapshot.sites,
          snapshot.quotes,
          snapshot.simDay,
          filter.station,
          filter.grade,
        );
        if (isModelGrade(filter.grade)) {
          // A missing/mismatched replay must not hide otherwise usable prices.
          try {
            const forecast = phase6At(loadPhase6Replay(filter.grade), filter.station, snapshot.simDay, board.selected.tenths);
            if (forecast) board.phase6 = forecast;
          } catch { /* fail closed: no frozen prediction */ }
        }
      }
    }
    return reply(board, board.state === "ready" ? 200 : 503);
  } catch {
    // Never send SQLite errors, config paths, vendor responses or secrets to a driver.
    return reply({ state: "unavailable" }, 503);
  }
}
