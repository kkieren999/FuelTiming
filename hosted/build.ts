import { build } from "esbuild";
import { existsSync, mkdirSync, readdirSync, readFileSync, copyFileSync } from "node:fs";
import { basename } from "node:path";
import manifest from "../app/manifest";
import { buildTape } from "./tape";
import { compareStrategies } from "../research/phase12/compare";

// Keep the normal Next.js app intact. Package the same React screens and
// precomputed forecasts for the serverless, owner-only phone deployment.
async function compile() {
  const client = await build({
    entryPoints: ["hosted/client.tsx"],
    outdir: "dist/ui",
    format: "esm",
    splitting: true,
    chunkNames: "[name]-[hash]",
    write: false,
    bundle: true,
    minify: true,
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    external: ["/icon.svg"],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const assets: Record<string, [string, string, boolean]> = {};
  for (const file of client.outputFiles) {
    const name = basename(file.path);
    assets["/" + name] = [
      name.endsWith(".js") ? "application/javascript" : "text/css",
      file.text,
      false,
    ];
  }
  function binary(path: string, type: string, file: string) {
    assets[path] = [type, readFileSync(file).toString("base64"), true];
  }
  for (const size of [192, 512])
    binary(`/icon-${size}.png`, "image/png", `public/icon-${size}.png`);
  for (const file of readdirSync("public/brands").sort()) {
    if (!/^[a-z0-9-]+\.(svg|png)$/.test(file)) continue;
    const type = file.endsWith(".svg") ? "image/svg+xml" : "image/png";
    binary("/brands/" + file, type, "public/brands/" + file);
  }
  for (const font of ["inter", "manrope"])
    binary(
      `/${font}.woff2`,
      "font/woff2",
      `node_modules/@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`,
    );
  binary("/market.json", "application/json", "data/brisbane.json.gz");
  assets["/api/validation/report"] = ["application/json",JSON.stringify(compareStrategies()),false];
  assets["/api/validation/risk-report"] = ["application/json",readFileSync("research/phase13/report.json","utf8"),false];
  assets["/api/validation/adaptive-report"] = ["application/json",readFileSync("research/phase14/report.json","utf8"),false];
  assets["/icon.svg"] = ["image/svg+xml", readFileSync("app/icon.svg", "utf8"), false];
  assets["/sw.js"] = ["application/javascript", readFileSync("public/sw.js", "utf8"), false];
  assets["/manifest.webmanifest"] = [
    "application/manifest+json",
    JSON.stringify(manifest()),
    false,
  ];
  assets["/"] = [
    "text/html",
    `<!doctype html><html lang="en-AU">
<head><meta charset="utf-8"><title>FuelTiming · Queensland</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#07533e"><meta name="robots" content="noindex,nofollow">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="FuelTiming">
<link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/icon-192.png">
<link rel="manifest" href="/manifest.webmanifest"><style>
@font-face{font-family:'Inter Variable';font-weight:100 900;src:url('/inter.woff2') format('woff2');font-display:swap}
@font-face{font-family:'Manrope Variable';font-weight:200 800;src:url('/manrope.woff2') format('woff2');font-display:swap}
</style><link rel="stylesheet" href="/client.css"><script type="module" src="/client.js"></script></head>
<body><div id="app"><div class="loading">Opening FuelTiming…</div></div></body></html>`,
    false,
  ];
  await build({
    entryPoints: ["hosted/worker.ts"],
    outfile: "dist/server/index.js",
    platform: "neutral",
    format: "esm",
    target: "es2022",
    bundle: true,
    minify: true,
    define: {
      BUNDLED_ASSETS: JSON.stringify(assets),
      SIMULATION_DATA: JSON.stringify(buildTape()),
    },
  });
  if (existsSync(".openai/hosting.json")) {
    mkdirSync("dist/.openai", { recursive: true });
    copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
  }
}
void compile();
