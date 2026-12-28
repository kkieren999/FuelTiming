import type { Grade } from "../lib/types";
import type { Payload } from "../server/push-types";
import { demoBoard, type Tape } from "./board";
import { parseSubscription, send } from "./transport";
import { inBrisbane } from "../server/signals";

export type Database = {
  prepare(query: string): {
    bind(...params: (string | number)[]): {
      first<T>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};
export type Environment = {
  DB: Database;
  PLATEAPI_KEY?: string;
  DEMO_VAPID_PUBLIC_KEY: string;
  DEMO_VAPID_PRIVATE_KEY: string;
};
export type Context = { waitUntil(task: Promise<unknown>): void };
type Device = { station: string; grade: Grade; watch: number; revision: string };

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader || request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return null;
  const data = new Uint8Array(4096);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder().decode(data.subarray(0, offset)));
      if (value.length + offset > data.length) {
        await reader.cancel();
        return null;
      }
      data.set(value, offset);
      offset += value.length;
    }
  } catch {
    return null;
  }
}

// Only a fingerprint and preferences persist. Requests supply the actual
// subscription, even when a test outlives the tab through waitUntil.
export async function handlePush(
  request: Request,
  env: Environment,
  ctx: Context,
  tape: Tape,
  index: number,
  checkedAt: number,
) {
  const keys = { publicKey: env.DEMO_VAPID_PUBLIC_KEY, privateKey: env.DEMO_VAPID_PRIVATE_KEY };
  if (!env.DB || !keys.publicKey || !keys.privateKey) return json({ error: "configuration" }, 503);
  if (request.method === "GET") return json({ publicKey: keys.publicKey });
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const origin = request.headers.get("origin");
  if (
    !origin ||
    origin !== new URL(request.url).origin ||
    (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin"
  )
    return json({ error: "forbidden" }, 403);

  const body = await readBody(request);
  const sub = await parseSubscription(body?.subscription);
  if (!sub) return json({ error: "subscription" }, 400);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(sub)),
  );
  const device = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const query = (sql: string, ...params: (number | string)[]) =>
    env.DB.prepare(sql).bind(...params);
  const read = () =>
    query(
      "SELECT station,grade,watch,revision FROM devices WHERE device=?",
      device,
    ).first<Device>();
  const { action } = body;
  const now = Date.now();
  if (action === "remove") {
    await query("DELETE FROM devices WHERE device=?", device).run();
    return json({ preference: null });
  }
  if (action === "save") {
    const { station, grade, watch } = body.preference ?? {};
    const slot = tape.sites.findIndex((s) => s.id === station);
    if (
      (grade !== "E10" && grade !== "U91") ||
      typeof watch !== "boolean" ||
      slot < 0 ||
      !inBrisbane(tape.sites[slot]) ||
      !tape[grade as Grade].offered.includes(slot)
    )
      return json({ error: "selection" }, 409);
    await query(
      `INSERT INTO devices (device,station,grade,watch,revision) VALUES (?,?,?,?,?)
      ON CONFLICT(device) DO UPDATE SET station=excluded.station,grade=excluded.grade,
      watch=excluded.watch,revision=excluded.revision`,
      device,
      station,
      grade,
      Number(watch),
      crypto.randomUUID(),
    ).run();
  }
  const row = await read();
  if (!row)
    return action === "status" ? json({ preference: null }) : json({ result: "missing" }, 404);
  const { station, grade, revision } = row;
  const name = tape.sites.find((s) => s.id === station)?.name;
  if (!name) return json({ result: "missing" }, 404);

  const deliver = async (payload: Payload, ttl: number) => {
    if ((await read())?.revision !== revision) return false;
    const code = await send(sub, payload, ttl, keys);
    if (code === 404 || code === 410) {
      await query("DELETE FROM devices WHERE device=? AND revision=?", device, revision).run();
    }
    return code >= 200 && code < 300;
  };
  if (action === "test" || action === "delay") {
    const allowed = await query(
      `UPDATE devices SET test_at=? WHERE device=? AND revision=?
      AND (test_at IS NULL OR test_at<=?) RETURNING device`,
      now,
      device,
      revision,
      now - 30000,
    ).first();
    if (!allowed) return json({ result: "limited" }, 429);
    const test = () =>
      deliver(
        {
          station,
          grade,
          title: "FuelTiming Demo · Test",
          tag: "test",
          body: `${name} · ${grade}. This is a test notification.`,
        },
        30,
      );
    if (action === "delay") {
      ctx.waitUntil(new Promise<void>((resolve) => setTimeout(resolve, 10000)).then(test));
      return json({ result: "queued" }, 202);
    }
    return (await test()) ? json({ result: "accepted" }) : json({ result: "failed" }, 502);
  }
  if (action !== "status" && action !== "save") return json({ error: "invalid" }, 400);

  // The hosted demo checks on opt-in and each new simulated close while
  // the board is active. Multiple tabs share the same delivery claim.
  const board = demoBoard(tape, index, checkedAt, now, new URLSearchParams({ station, grade }));
  const d = board?.state === "ready" ? board.timing?.current : null;
  const expires = checkedAt + 300000;
  const ttl = Math.floor((expires - now) / 1000);
  if (
    d &&
    ttl > 0 &&
    ttl <= 300 &&
    (d.action === "Fill up" || (row.watch && d.action === "Watch"))
  ) {
    const tag = `demo-${station}-${grade}-${d.day}`;
    const key = device + tag;
    await query("DELETE FROM claims WHERE expires<=?", now).run();
    const claimed = await query(
      "INSERT OR IGNORE INTO claims (key,expires) VALUES (?,?) RETURNING key",
      key,
      expires,
    ).first();
    if (claimed)
      ctx.waitUntil(
        deliver(
          {
            title: `FuelTiming Demo · ${d.action}`,
            tag,
            station,
            grade,
            body: `${name} · ${grade} · ${(d.tenths / 10).toFixed(1)}¢/L · Day ${d.day + 1}`,
          },
          ttl,
        ),
      );
  }
  return json({ preference: { station, grade, watch: !!row.watch, name } });
}
