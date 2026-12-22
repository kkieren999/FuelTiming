import { resolve } from "node:path";
import type { Source } from "./feed";

export function mode(): Source | "off" {
  const value = process.env.FUELTIMING_MODE?.trim() || "off";
  if (value === "off" || value === "demo" || value === "qld") return value;
  throw new Error("Expected FUELTIMING_MODE to be off, demo or qld.");
}

// Both processes resolve the same private directory. Never use public/ for this.
export function dataPath(filename: string) {
  const dir = resolve(process.env.FUELTIMING_DIR?.trim() || ".data/prices");
  const webroot = resolve("public");
  if (dir === webroot || dir.startsWith(webroot + "/") || dir.startsWith(webroot + "\\")) {
    throw new Error("Use a private data directory.");
  }
  return resolve(dir, filename);
}

export function fastDemo() {
  return process.env.FUELTIMING_DEMO_FAST === "1";
}

export function database(source: Source) {
  if (source === "demo")
    return dataPath(fastDemo() ? "simulation-fast.sqlite" : "simulation.sqlite");
  return dataPath("qld.sqlite");
}
