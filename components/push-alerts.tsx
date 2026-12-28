"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellRing, Check, Clock3, Eye, Send, X } from "lucide-react";
import type { Board } from "../lib/board";
import { fuelShort, isModelGrade } from "../lib/fuels";
import type { Preference } from "../server/push-types";
import type { PersonalFuel } from "./personal-fuel";
import { DEFAULT_ALERT_HORIZON, type AlertPlan } from "../lib/smart-alert";
import "./push-alerts.css";

type Saved = Preference & { name: string; background?:boolean;monitorUntil?:number|null;horizon?:number;
  planId?:string|null;lastChecked?:number|null;lastAlert?:number|null;lastAlertKind?:string|null;backgroundCheckedAt?:number|null };
type AlertPreference=Preference & {background?:boolean;horizon?:number;plan?:AlertPlan|null};
type Device = { registration: ServiceWorkerRegistration; key: Uint8Array<ArrayBuffer> };
type Action = "status" | "save" | "test" | "delay" | "smart-delay" | "remove";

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
  preference?: AlertPreference,
  planId?:string|null,
): Promise<Saved | null> {
  const response = await fetch("/api/push", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription: sub.toJSON(), preference, ...(planId!==undefined?{planId}:{}) }),
    signal: AbortSignal.timeout(12000),
    keepalive: action==="status"||action==="remove",
  });
  if (!response.ok) {
    if (response.status === 429) throw Error("Wait 30 seconds between test notifications.");
    if (response.status === 409)
      throw Error(
        "Couldn’t save this station and grade. Check the demo feed or try another grade.",
      );
    if (action === "test" || action === "delay" || action === "smart-delay")
      throw Error("The test wasn’t accepted. Check your connection and reopen Alerts.");
    throw Error("Couldn’t update notifications. Reopen Alerts and try again.");
  }
  const body = await response.json();
  if ((action === "delay" || action === "smart-delay") && (response.status !== 202 || body.result !== "queued"))
    throw Error("Couldn’t confirm the delayed test. Check your notifications before trying again.");
  return body.preference ?? null;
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

export function PushAlerts({
  board,
  hostedDemo = false,
  personal,
}: {
  board: Board | null;
  hostedDemo?: boolean;
  personal?:PersonalFuel;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const version = useRef(0);
  const [device, setDevice] = useState<Device>();
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [watch, setWatch] = useState(false);
  const [horizon,setHorizon]=useState(DEFAULT_ALERT_HORIZON);
  const [usePlan,setUsePlan]=useState(false);
  const [working, setWorking] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const cooling = cooldown > 0;
  const selected = board?.selected;
  const same = !!saved && saved.station === selected?.id && saved.grade === board?.grade;
  const currentConfirmation=personal?.activeConfirmation;
  const planAvailable=!!(hostedDemo&&personal?.loaded&&!personal.sample&&currentConfirmation&&
    currentConfirmation.maxSafeWaitDays>0&&selected?.id===personal.quote?.stationId&&
    personal.quote?.grade===board?.grade&&["WAIT","FILL UP"].includes(personal.result.action)&&
    personal.result.horizon!==null&&personal.result.horizon>0);
  const currentPlanId=hostedDemo&&personal?.loaded&&!personal.sample&&currentConfirmation&&currentConfirmation.maxSafeWaitDays>0?currentConfirmation.confirmedAt:null;
  // Only repeat an ID already shared with explicit consent. A transition,
  // cleared range or fuel-up revokes the saved plan without uploading history.
  const planStatus=hostedDemo&&personal?.loaded?(saved?.planId===currentPlanId?currentPlanId:null):undefined;
  const changed = !same || saved?.watch !== watch || (hostedDemo&&
    (!saved?.background||saved.horizon!==horizon||!!saved.planId!==(usePlan&&planAvailable)));
  const canSelect =
    board?.source === "demo" && board.timing && selected && selected.reportedAt !== null;
  const active = !!saved && (!hostedDemo || !!saved.background);
  const fast = board?.timing?.stepSeconds === 10;

  // Use elapsed time so locking the phone doesn't pause the shared test limit.
  useEffect(() => {
    if (!cooling) return;
    const until = Date.now() + 30_000;
    const timer = window.setInterval(() => {
      setCooldown(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooling]);

  // Restore a prior choice without registering anything or prompting on page load.
  useEffect(() => {
    const token = ++version.current;
    if (support() || Notification.permission !== "granted") return;
    (async () => {
      const current = await navigator.serviceWorker.getRegistration("/");
      const existing = await current?.pushManager.getSubscription();
      if (existing) {
        const pref = await api("status", existing,undefined,planStatus);
        if (version.current === token) setSaved(pref);
      }
    })().catch(() => {
      /* Opening the dialog retries the check. */
    });
    return () => {
      version.current++;
    };
  }, [hostedDemo ? board?.checkedAt : null, hostedDemo?currentPlanId:undefined,hostedDemo?personal?.loaded:undefined]);

  async function open() {
    if (working) return;
    version.current++;
    setDevice(undefined);
    setSub(null);
    setMessage("");
    setError("");
    setWatch(false);
    setUsePlan(false);
    setHorizon(DEFAULT_ALERT_HORIZON);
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
      const pref = current ? await api("status", current,undefined,planStatus) : null;
      setDevice(next);
      setSub(current);
      setSaved(pref);
      setWatch(pref?.watch ?? false);
      setHorizon(pref?.horizon??DEFAULT_ALERT_HORIZON);
      setUsePlan(!!pref?.planId&&planAvailable);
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

  async function act(action: Exclude<Action, "status">) {
    if (!device || working) return;
    if ((action === "delay" || action === "smart-delay") && !hostedDemo) return;
    if ((action === "test" || action === "delay" || action === "smart-delay") && cooling) return;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      if (action === "save" && board && isModelGrade(board.grade) && canSelect) {
        // subscribe() must run directly from this explicit user gesture.
        const current =
          sub ??
          (await device.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: device.key,
          }));
        setSub(current);
        const plan:AlertPlan|null=usePlan&&planAvailable&&personal&&currentConfirmation?{
          confirmation:currentConfirmation,
          fillTimes:personal.fills.filter(f=>f.vehicleId===currentConfirmation.vehicleId&&Date.parse(f.at)<=Date.parse(currentConfirmation.confirmedAt)).slice(-9).map(f=>f.at),
          session:personal.result.session??personal.activeSession,
        }:null;
        const pref = await api("save", current, {
          station: selected.id,
          grade: board.grade,
          watch,
          ...(hostedDemo?{background:true,horizon,plan}:{}),
        });
        if (!pref) throw Error("No active subscription. Please try again.");
        setSaved(pref);
        setMessage(
          hostedDemo ? "Background alerts are on for 24 hours. Try the smart test below." : "Alerts saved. You can close this tab.",
        );
      } else if ((action === "test" || action === "delay" || action === "smart-delay") && sub) {
        await api(action, sub);
        if (hostedDemo) setCooldown(30);
        setMessage(
          (action === "delay" || action === "smart-delay")
            ? "queued"
            : "The push service accepted the test. Check your notifications.",
        );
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
            <h2 id="push-title">{hostedDemo?"Smart fuel alerts":"Fuel alerts"}</h2>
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
                  {same&&active ? "Alerts on" : "Selected on the board"} ·{" "}
                  {board ? fuelShort[board.grade] : "Demo"}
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
                  <p>{hostedDemo?"The updated timing model favours buying rather than waiting.":"A rise of 10¢/L or more looks likely within a week."}</p>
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
                  <p>{hostedDemo?"Notify me when the model switches to watching prices.":"Let me know about weaker signals too."}</p>
                </div>
              </label>
              {hostedDemo&&<>
                <div className="push-horizon">
                  <label htmlFor="push-horizon">Price outlook</label>
                  <select id="push-horizon" value={horizon} onChange={e=>setHorizon(Number(e.target.value))} disabled={working||!!blocked}>
                    {[1,2,3,4,5].map(d=><option key={d} value={d}>{d===1?"24 hours":d+" days"}</option>)}
                  </select>
                </div>
                {planAvailable&&<label>
                  <input type="checkbox" checked={usePlan} onChange={e=>setUsePlan(e.target.checked)} disabled={working||!!blocked||!device}/>
                  <div><strong>Use my current timing check</strong><p>Share your confirmed waiting limit and up to nine recent fuel-up dates for this check. No rego, receipt prices or location history.</p></div>
                </label>}
              </>}
            </div>
            {hostedDemo&&same&&saved?.background&&<div className="push-status">
              <strong>Background monitoring enabled</strong>
              <small>{saved.monitorUntil?"Expires "+new Intl.DateTimeFormat("en-AU",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Australia/Brisbane"}).format(new Date(saved.monitorUntil)):""}</small>
              <small>{saved.backgroundCheckedAt?"Last server run: "+new Intl.DateTimeFormat("en-AU",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Australia/Brisbane"}).format(new Date(saved.backgroundCheckedAt)):"Waiting for first scheduled check"}</small>
            </div>}
            <p className="push-demo">
              <Eye size={17} />
              {hostedDemo ? (
                <span>
                  <strong>Simulation only.</strong> The server can check without the app open. The smart test uses the current model after 10 seconds. Neither confirms your real fuel range.
                </span>
              ) : (
                <span>
                  <strong>Simulation only.</strong> Alerts use generated prices and may appear on
                  your lock screen.{" "}
                  {fast
                    ? "In fast mode, alerts can arrive 30 seconds apart."
                    : "One simulated day passes every five minutes."}
                </span>
              )}
            </p>
            {!canSelect && !blocked && (
              <p className="muted">
                Alerts cover E10 and U91 at reporting stations in the Brisbane model area.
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
                {message === "queued" ? (
                  cooldown > 20 ? (
                    <strong className="push-queued">Lock your phone now… Test queued.</strong>
                  ) : (
                    "Check your lock screen for the test notification."
                  )
                ) : (
                  message
                )}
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
                    ? hostedDemo?"Turn on background alerts":"Turn on alerts"
                    : hostedDemo&&!saved.background?"Enable background alerts":same
                      ? "Save changes"
                      : "Switch alerts here"}
              </button>
            )}
            {sub && (
              <div className={hostedDemo ? "push-controls hosted" : "push-controls"}>
                {active && !blocked && (
                  <button
                    className="outline"
                    disabled={working || cooling}
                    onClick={() => act("test")}
                  >
                    <Send size={15} />
                    Send test
                  </button>
                )}
                {hostedDemo && active && !blocked && (
                  <>
                    <button
                      className="outline"
                      disabled={working || cooling}
                      onClick={() => act("delay")}
                    >
                      <Clock3 size={15} /> Test in 10s
                    </button>
                    <button className="primary push-smart-test" disabled={working||cooling} onClick={()=>act("smart-delay")}>
                      <Clock3 size={15}/> Smart test in 10 seconds
                    </button>
                    {cooling && <small>Test again in {cooldown}s</small>}
                  </>
                )}
                <button className="link" disabled={working} onClick={() => act("remove")}>
                  Turn off alerts
                </button>
              </div>
            )}
            <small>
              {hostedDemo
                ? "One station and grade per browser. Enabling alerts saves an encrypted push subscription and your choices for 24 hours. Your optional timing check expires or is cleared on a new fuel-up. Turn off alerts at any time."
                : "One station and grade per browser. FuelTiming saves your browser subscription and alert choices on the demo server until you turn them off."}
            </small>
          </div>
        </div>
      </dialog>
    </>
  );
}
