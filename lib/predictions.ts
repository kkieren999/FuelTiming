import type { Grade } from "./types";

export type Decision = {
  day: number;
  siteId: string;
  grade: Grade;
  tenths: number;
  action: "Fill up" | "Watch" | "Wait" | "Monitor";
  reason: string;
  phase: string;
  rising: number;
  observed: number;
};
export type Outcome = {
  status: "Pending" | "Hit" | "Miss" | "Incomplete";
  leadDays: number | null;
  change: number | null;
};
export type Scorecard = {
  total: number;
  pending: number;
  incomplete: number;
  fill: { hits: number; scored: number };
  watch: { hits: number; scored: number };
  retention: number | null;
};

export type LoggedAlert = Decision & Outcome & { name: string };
export type RecordView = { scores: Scorecard; alerts: LoggedAlert[] };
export type Timing = {
  day: number;
  through: number;
  stepSeconds: number | null;
  current: Decision | null;
  station: RecordView;
  sample: RecordView;
};
