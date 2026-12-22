import { buildPushPayload } from "@block65/webcrypto-web-push";
import { trustedEndpoint } from "../lib/push-endpoint";
import type { Payload, Subscription } from "../server/push-types";

// Reject alternate encodings so the same device always has the same identity.
function decode(value: string) {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const canonical = btoa(raw).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return canonical === value ? Uint8Array.from(raw, (ch) => ch.charCodeAt(0)) : null;
}

export async function parseSubscription(value: unknown): Promise<Subscription | null> {
  const sub = value as Partial<Subscription> | null;
  if (typeof sub?.endpoint !== "string" || !trustedEndpoint(sub.endpoint) || !sub.keys) return null;
  const {
    endpoint,
    keys: { auth, p256dh },
  } = sub;
  if (
    typeof auth !== "string" ||
    auth.length !== 22 ||
    typeof p256dh !== "string" ||
    p256dh.length !== 87
  )
    return null;
  try {
    const key = decode(p256dh);
    if (key?.[0] !== 4 || key.length !== 65 || decode(auth)?.length !== 16) return null;
    // Let Web Crypto validate the browser's public key.
    await crypto.subtle.importKey("raw", key, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return { endpoint, keys: { auth, p256dh } };
  } catch {
    return null;
  }
}

export async function send(
  sub: Subscription,
  payload: Payload,
  ttl: number,
  keys: { publicKey: string; privateKey: string },
): Promise<number> {
  const target = await parseSubscription(sub);
  if (!target || !Number.isSafeInteger(ttl) || ttl < 1) return 400;
  try {
    const request = await buildPushPayload(
      { data: payload, options: { ttl } },
      { ...target, expirationTime: null },
      { ...keys, subject: "https://github.com/kkieren999/FuelTiming" },
    );
    const response = await fetch(target.endpoint, {
      ...request,
      // Return 3xx as a failed send. Never forward a signed request elsewhere.
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel().catch(() => {});
    return response.status;
  } catch {
    // Do not expose provider responses, transport errors, endpoints or keys.
    return 0;
  }
}
