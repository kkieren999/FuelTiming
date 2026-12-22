"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellRing, Check, Eye, Send, X } from "lucide-react";
import type { Board } from "../lib/board";
import type { Preference } from "../server/push-types";
import "./push-alerts.css";

type Saved = Preference & { name: string };
type Device = { registration: ServiceWorkerRegistration; key: Uint8Array<ArrayBuffer> };
type Action = "status" | "save" | "test" | "remove";

function support() {
  if (!window.isSecureContext)
    return "Open FuelTiming over HTTPS or on localhost to enable notifications.";
  if (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    if (
      !matchMedia("(display-mode: standalone)").matches &&
      !(navigator as Navigator & { standalone?: boolean }).standalone
    )
      return "On iPhone or iPad, use Share → Add to Home Screen. Open FuelTiming from its icon to enable alerts.";
  }
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window))
    return "This browser doesn’t support Web Push. Try a supported browser outside private browsing.";
  if (Notification.permission === "denied")
    return "Notifications are blocked. Allow them in this site’s browser settings, then reopen Alerts.";
  return "";
}

async function api(
  action: Action,
  sub: PushSubscription,
  preference?: Preference,
): Promise<Saved | null> {
  const response = await fetch("/api/push", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription: sub.toJSON(), preference }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    if (response.status === 429) throw Error("Wait 30 seconds between test notifications.");
    if (response.status === 409)
      throw Error(
        "Couldn’t save this station and grade. Check the demo feed or try another grade.",
      );
    if (action === "test")
      throw Error("The test wasn’t accepted. Check your connection and reopen Alerts.");
    throw Error("Couldn’t update notifications. Reopen Alerts and try again.");
  }
  return (await response.json()).preference ?? null;
}

async function prepare(): Promise<Device> {
  const response = await fetch("/api/push", {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error();
  const { publicKey } = await response.json();
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
  const activate = async () => {
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    return navigator.serviceWorker.ready;
  };
  // serviceWorker.ready never rejects when installation is blocked.
  let timeout: number | undefined;
  try {
    const registration = await Promise.race([
      activate(),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(reject, 12000);
      }),
    ]);
    return { registration, key };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function PushAlerts({ board }: { board: Board | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const version = useRef(0);
  const [device, setDevice] = useState<Device>();
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [watch, setWatch] = useState(false);
  const [working, setWorking] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const selected = board?.selected;
  const same = !!saved && saved.station === selected?.id && saved.grade === board?.grade;
  const changed = !same || saved?.watch !== watch;
  const canSelect = board?.source === "demo" && selected && selected.reportedAt !== null;
  const active = !!saved;
  const fast = board?.timing?.stepSeconds === 10;

  // Restore a prior choice without registering anything or prompting on page load.
  useEffect(() => {
    const token = ++version.current;
    if (support() || Notification.permission !== "granted") return;
    (async () => {
      const current = await navigator.serviceWorker.getRegistration("/");
      const existing = await current?.pushManager.getSubscription();
      if (existing) {
        const pref = await api("status", existing);
        if (version.current === token) setSaved(pref);
      }
    })().catch(() => {
      /* Opening the dialog retries the check. */
    });
    return () => {
      version.current++;
    };
  }, []);

  async function open() {
    if (working) return;
    version.current++;
    setDevice(undefined);
    setSub(null);
    setMessage("");
    setError("");
    setWatch(false);
    dialog.current?.showModal();
    const problem = support();
    setBlocked(problem);
    if (problem) {
      setSaved(null);
      return;
    }
    setWorking(true);
    try {
      const next = await prepare();
      const current = await next.registration.pushManager.getSubscription();
      const pref = current ? await api("status", current) : null;
      setDevice(next);
      setSub(current);
      setSaved(pref);
      setWatch(pref?.watch ?? false);
      const key = current?.options.applicationServerKey;
      const previous = key && new Uint8Array(key);
      if (previous && !next.key.every((b, i) => b === previous[i])) {
        setBlocked(
          "This browser is linked to an older demo. Turn off its alerts here, then reopen Alerts.",
        );
      }
    } catch {
      setError(
        "Couldn’t prepare browser notifications. Check the demo server and your connection, then reopen Alerts.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function act(action: "save" | "test" | "remove") {
    if (!device || working) return;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      if (action === "save" && board && canSelect) {
        // subscribe() must run directly from this explicit user gesture.
        const current =
          sub ??
          (await device.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: device.key,
          }));
        setSub(current);
        const pref = await api("save", current, {
          station: selected.id,
          grade: board.grade,
          watch,
        });
        if (!pref) throw Error("No active subscription. Please try again.");
        setSaved(pref);
        setMessage("Alerts saved. You can close this tab.");
      } else if (action === "test" && sub) {
        await api("test", sub);
        setMessage("The push service accepted the test. Check your notifications.");
      } else if (action === "remove" && sub) {
        await api("remove", sub);
        setSaved(null);
        setWatch(false);
        await sub.unsubscribe();
        setSub(null);
        if (blocked) setDevice(undefined);
        setBlocked("");
        setMessage("Demo alerts are off on this browser.");
      }
    } catch (err) {
      const problem = support();
      if (problem) setBlocked(problem);
      else
        setError(
          err instanceof Error && err.name === "Error"
            ? err.message
            : "Couldn’t complete that request. Check notification permissions and your connection, then try again.",
        );
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <button
        className="outline alerts-trigger"
        aria-haspopup="dialog"
        aria-label="Alerts"
        data-active={active}
        onClick={open}
      >
        {active ? <BellRing size={16} /> : <Bell size={16} />}Alerts{active && <i />}
      </button>
      <dialog
        ref={dialog}
        className="push-dialog"
        aria-labelledby="push-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="dialog-inner">
          <div className="between dialog-head">
            <h2 id="push-title">Fuel alerts</h2>
            <button
              className="icon-btn"
              aria-label="Close alerts"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <div className="push-content">
            <div className="push-station">
              <span>
                <BellRing size={20} />
              </span>
              <div>
                <small>
                  {same ? "Alerts on" : "Selected on the board"} · {board?.grade ?? "Demo"}
                </small>
                <h3>{selected?.name ?? "Choose a station"}</h3>
              </div>
            </div>
            {saved && !same && (
              <p className="push-prior">
                Currently following{" "}
                <strong>
                  {saved.name} · {saved.grade}
                </strong>
                . Saving replaces this choice.
              </p>
            )}
            <div className="push-options">
              <div>
                <span className="push-check">
                  <Check size={15} />
                </span>
                <div>
                  <strong>Fill up</strong>
                  <p>A rise of 10¢/L or more looks likely within a week.</p>
                </div>
              </div>
              <label>
                <input
                  type="checkbox"
                  aria-label="Include Watch alerts"
                  checked={watch}
                  onChange={(e) => {
                    setWatch(e.target.checked);
                    setMessage("");
                  }}
                  disabled={working || !!blocked || !device}
                />
                <div>
                  <strong>Also send Watch alerts</strong>
                  <p>Let me know about weaker signals too.</p>
                </div>
              </label>
            </div>
            <p className="push-demo">
              <Eye size={17} />
              <span>
                <strong>Simulation only.</strong> Alerts use generated prices and may appear on your
                lock screen.{" "}
                {fast
                  ? "In fast mode, alerts can arrive 30 seconds apart."
                  : "One simulated day passes every five minutes."}
              </span>
            </p>
            {!canSelect && !blocked && (
              <p className="muted">
                Choose a station and grade with a reported price to set alerts.
              </p>
            )}
            {blocked && (
              <p className="push-feedback" role="status">
                {blocked}
              </p>
            )}
            {error && (
              <p className="push-feedback danger" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="push-feedback green" role="status">
                {message}
              </p>
            )}
            {!blocked && changed && (
              <button
                className="primary push-save"
                disabled={working || !device || !canSelect}
                onClick={() => act("save")}
              >
                <Bell size={17} />
                {working
                  ? "Checking…"
                  : !saved
                    ? "Turn on alerts"
                    : same
                      ? "Save changes"
                      : "Switch alerts here"}
              </button>
            )}
            {sub && (
              <div className="push-controls">
                {active && !blocked && (
                  <button className="outline" disabled={working} onClick={() => act("test")}>
                    <Send size={15} />
                    Send test
                  </button>
                )}
                <button className="link" disabled={working} onClick={() => act("remove")}>
                  Turn off alerts
                </button>
              </div>
            )}
            <small>
              One station and grade per browser. FuelTiming saves your browser subscription and
              alert choices on the demo server until you turn them off.
            </small>
          </div>
        </div>
      </dialog>
    </>
  );
}
