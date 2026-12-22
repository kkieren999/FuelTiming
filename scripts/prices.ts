import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dataPath, database, fastDemo, mode } from "../server/config";
import { demoFeed } from "../server/demo";
import { qldFeed } from "../server/qld";
import { sync } from "../server/store";
import { dispatch } from "../server/push-store";
import { sender } from "../server/web-push";

async function main() {
  const command = process.argv[2];
  const isDemo = command === "demo" || command === "demo:fast";
  if (!isDemo && !["sync", "worker"].includes(command))
    throw Error("Expected sync, worker or demo.");
  if (isDemo) {
    process.env.FUELTIMING_MODE = "demo";
    process.env.FUELTIMING_DEMO_FAST = command === "demo:fast" ? "1" : "0";
    delete process.env.QLD_FUEL_TOKEN;
  }
  const source = mode();
  if (source === "off") {
    console.error("Set FUELTIMING_MODE to demo or qld to start price updates.");
    process.exitCode = 1;
    return;
  }
  const token = process.env.QLD_FUEL_TOKEN?.trim();
  if (source === "qld" && !token) {
    console.error("The qld worker needs QLD_FUEL_TOKEN. No request made.");
    process.exitCode = 1;
    return;
  }
  if (source === "qld" && !existsSync(dataPath("qld-notices.txt"))) {
    console.warn("Prices will stay private until you add qld-notices.txt. See LIVE.md.");
  }
  const file = database(source);
  const fast = source === "demo" && fastDemo();
  const feed = source === "demo" ? demoFeed(Date.now, fast) : qldFeed(token ?? "");
  let sending = false;
  const notify = async () => {
    if (source !== "demo" || sending) return;
    sending = true;
    try {
      await dispatch(file, sender());
    } catch {
      console.error("Demo notification check failed. Check the private data directory.");
    } finally {
      sending = false;
    }
  };
  const poll = async () => {
    try {
      const result = await sync(file, source, feed);
      console.log(new Date().toISOString(), source, result);
      if (result === "updated") await notify();
      return true;
    } catch (error) {
      // Never print response bodies, stack traces or request headers.
      const message = error instanceof Error ? error.message : "";
      const reason =
        message.startsWith("Queensland fuel feed ") || message.startsWith("Fuel ")
          ? message
          : "Check the private data directory, catalogue and database.";
      console.error(new Date().toISOString(), source, "update failed.", reason);
      return false;
    }
  };

  const first = await poll();
  if (command === "sync" || (isDemo && !first)) {
    if (!first) process.exitCode = 1;
    return;
  }
  // The storage lease also covers overlapping ticks and duplicate processes.
  const timer = setInterval(poll, fast ? 10_000 : 300_000);
  // Handle new opt-ins and retryable push failures without polling for prices.
  const pushes = source === "demo" ? setInterval(notify, fast ? 2_000 : 10_000) : undefined;
  if (isDemo) {
    const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
    const web = spawn(process.execPath, [next, "dev", ...process.argv.slice(3)], {
      stdio: "inherit",
    });
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => web.kill(signal));
    }
    web.on("exit", (code) => {
      clearInterval(timer);
      clearInterval(pushes);
      process.exitCode = code ?? 0;
    });
  }
}

main().catch(() => {
  console.error("Could not start price updates. Check FUELTIMING_MODE, data path and credentials.");
  process.exitCode = 1;
});
