import type { Grade } from "../lib/types";

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Preference = { station: string; grade: Grade; watch: boolean };
export type Payload = { title: string; body: string; tag: string; station: string; grade: Grade; expiresAt?: number };
export type Send = (subscription: Subscription, payload: Payload, ttl: number) => Promise<number>;
