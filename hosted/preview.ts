// Local preview of the hosted bundle. The production Worker uses a D1 binding
// and independent, persistent Web Push keys instead of this in-memory fixture.
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { generateVAPIDKeys } from "web-push";
import type { Environment } from "./push";

async function preview() {
  const module = await import(pathToFileURL("dist/server/index.js").href);
  const worker = module.default.fetch ? module.default : module.default.default;
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("drizzle/" + file, "utf8"));
  const keys = generateVAPIDKeys();
  const env: Environment = {
    DEMO_VAPID_PRIVATE_KEY: keys.privateKey,
    DEMO_VAPID_PUBLIC_KEY: keys.publicKey,
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return {
          bind(...values) {
            return {
              first: async <T>() => (stmt.get(...values) as T | undefined) ?? null,
              all: async <T>() => ({results:stmt.all(...values) as T[]}),
              run: async () => stmt.run(...values),
            };
          },
        };
      },
    },
  };
  const port = Number(process.env.PORT || 3000);
  createServer(async (req, res) => {
    try {
      const origin = "http://" + req.headers.host;
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const request = new Request(new URL(req.url || "/", origin), {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      const response: Response = await worker.fetch(request, env, {
        waitUntil: (task: Promise<unknown>) => task.catch(() => {}),
      });
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  }).listen(port, "0.0.0.0", () => console.log(`Preview ready on port ${port}`));
}
void preview();
