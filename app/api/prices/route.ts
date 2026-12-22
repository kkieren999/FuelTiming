import { readFileSync } from "node:fs";
import { parseFilters, project } from "../../../server/board";
import { database, dataPath, mode } from "../../../server/config";
import { readTiming } from "../../../server/ledger";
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
  const filter = parseFilters(new URL(request.url).searchParams);
  if (!filter) return reply({ state: "invalid" }, 400);
  try {
    const source = mode();
    if (source === "off") return reply({ state: "off" });
    const snapshot = readSnapshot(database(source), source);
    const notice =
      source === "qld" && snapshot ? readFileSync(dataPath("qld-notices.txt"), "utf8").trim() : "";
    const board = project(snapshot, source, filter, Date.now(), notice);
    if (board.state === "ready" && snapshot) {
      board.timing = readTiming(database(source), source, snapshot, filter.station, filter.grade);
    }
    return reply(board, board.state === "ready" ? 200 : 503);
  } catch {
    // Never send SQLite errors, config paths, vendor responses or secrets to a driver.
    return reply({ state: "unavailable" }, 503);
  }
}
