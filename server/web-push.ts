import { ECDH, randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { generateVAPIDKeys, sendNotification, type VapidKeys } from "web-push";
import { dataPath, mode } from "./config";
import type { Send, Subscription } from "./push-types";

// Never send HTTPS requests to arbitrary URLs supplied by the client. Check
// both at registration and on send, including subscriptions already on disk.
function trustedEndpoint(value: string): boolean {
  if (value.length > 2048 || !value.startsWith("https://")) return false;
  const url = new URL(value);
  if (url.href !== value || url.port || url.username || url.password || url.hash) return false;
  switch (url.hostname) {
    case "fcm.googleapis.com":
      return /^\/(fcm\/send|wp)\/.+/.test(url.pathname);
    case "updates.push.services.mozilla.com":
      return url.pathname.startsWith("/wpush/");
    case "web.push.apple.com":
      return url.pathname.length > 1;
    default:
      return (
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith("/w/")
      );
  }
}

export function subscription(value: unknown): Subscription | null {
  const sub = value as Partial<Subscription> | null;
  if (typeof sub?.endpoint !== "string" || !sub.keys) return null;
  const { p256dh, auth } = sub.keys;
  if (
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    p256dh.length !== 87 ||
    auth.length !== 22
  )
    return null;
  try {
    if (!trustedEndpoint(sub.endpoint)) return null;
    const key = Buffer.from(p256dh, "base64url");
    if (
      key[0] !== 4 ||
      key.toString("base64url") !== p256dh ||
      Buffer.from(auth, "base64url").toString("base64url") !== auth
    )
      return null;
    ECDH.convertKey(key, "prime256v1"); // Reject malformed browser public keys.
    return { endpoint: sub.endpoint, keys: { p256dh, auth } };
  } catch {
    return null;
  }
}

// A separate, reusable demo identity per private data directory. Publish
// only a complete key pair even if the web server and worker start together.
function identity(): VapidKeys {
  if (mode() !== "demo") throw Error("Demo push disabled");
  const file = dataPath("demo-vapid.json");
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const temporary = file + "." + randomUUID();
    writeFileSync(temporary, JSON.stringify(generateVAPIDKeys()), { mode: 0o600, flag: "wx" });
    try {
      linkSync(temporary, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally {
      unlinkSync(temporary);
    }
  }
  const keys: VapidKeys = JSON.parse(readFileSync(file, "utf8"));
  if (
    typeof keys.publicKey !== "string" ||
    typeof keys.privateKey !== "string" ||
    keys.publicKey.length !== 87 ||
    keys.privateKey.length !== 43
  )
    throw Error("Invalid push configuration");
  return keys;
}

export const publicKey = () => identity().publicKey;

export function sender(): Send {
  const { publicKey, privateKey } = identity();
  const subject =
    process.env.FUELTIMING_PUSH_SUBJECT?.trim() || "https://github.com/kkieren999/FuelTiming";
  return async (sub, payload, ttl) => {
    if (mode() !== "demo" || !subscription(sub)) return 400;
    try {
      const result = await sendNotification(sub, JSON.stringify(payload), {
        vapidDetails: { subject, publicKey, privateKey },
        TTL: ttl,
        timeout: 5000,
      });
      return result.statusCode;
    } catch (error) {
      // Never propagate provider response bodies or the private endpoint URL.
      const status = (error as { statusCode?: number })?.statusCode;
      return typeof status === "number" ? status : 0;
    }
  };
}
