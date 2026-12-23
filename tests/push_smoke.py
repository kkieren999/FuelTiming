"""After npm run build, run with Playwright. Uses an isolated local DB and no push provider."""
import json
import os
import socket
import subprocess
import tempfile
import time

from playwright.sync_api import expect, sync_playwright

# Headless Chromium cannot register with a real provider. Keep its service
# worker and the actual subscription API, substituting only the browser device.
DEVICE = r"""
Object.defineProperty(Notification, "permission", {get: () => "granted"});
const b64 = bytes => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g,"-").replace(/\//g,"_").replace(/=/g,"");
PushManager.prototype.getSubscription = async function () {
  const saved = sessionStorage.getItem("device");
  return saved && {
    options: {},
    toJSON: () => JSON.parse(saved),
    unsubscribe: async () => { sessionStorage.removeItem("device"); return true; },
  };
};
PushManager.prototype.subscribe = async function (options) {
  if (!options.userVisibleOnly || options.applicationServerKey.length !== 65)
    throw Error("Missing Web Push configuration");
  const pair = await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const key = new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey));
  sessionStorage.setItem("device", JSON.stringify({
    endpoint:"https://fcm.googleapis.com/fcm/send/isolated-test",
    keys:{p256dh:b64(key), auth:b64(crypto.getRandomValues(new Uint8Array(16)))},
  }));
  return this.getSubscription();
};
"""


def check(browser, origin, width):
    context = browser.new_context(viewport={"width": width, "height": 844})
    page = context.new_page()
    page.set_default_timeout(8000)
    page.add_init_script(DEVICE)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    session = context.new_cdp_session(page)
    registrations = []
    session.on("ServiceWorker.workerRegistrationUpdated",
               lambda event: registrations.extend(event["registrations"]))
    session.send("ServiceWorker.enable")
    actions = []

    def push_api(route):
        request = route.request
        if request.method == "POST":
            action = request.post_data_json["action"]
            actions.append(action)
            if action == "test":
                # The transport is exercised separately in push-worker.test.ts.
                return route.fulfill(json={"result": "accepted"})
        route.continue_()

    page.route("**/api/push", push_api)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    page.goto(origin + "/prices")
    expect(page.locator(".ft-verdict")).to_be_visible()
    assert not actions
    button("Alerts").click()
    panel = page.locator(".push-dialog")
    on = button("Turn on alerts")
    expect(on).to_be_enabled()
    expect(panel).to_contain_text("Simulation only")
    expect(panel).to_contain_text("Freedom Fuels Mt Gravatt")
    watch = page.get_by_label("Include Watch alerts")
    expect(watch).not_to_be_checked()
    assert not actions
    assert panel.evaluate("el => el.scrollWidth <= el.clientWidth")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    on.click()
    expect(panel).to_contain_text("Alerts saved")
    watch.check()
    button("Save changes").click()
    expect(button("Save changes")).to_have_count(0)
    button("Send test").click()
    expect(panel).to_contain_text("accepted the test")

    # Inject a synthetic push into Chromium. Capture the OS-facing call.
    worker = context.service_workers[0]
    worker.evaluate("""() => {
      self.notes = [];
      self.registration.showNotification = async (title, opts) => self.notes.push({title, opts});
    }""")
    payload = {"title": "FuelTiming Demo · Fill up", "tag": "demo-61401545-E10-79",
               "body": "Freedom Fuels Mt Gravatt · E10 · 169.9¢/L · Day 80",
               "station": "61401545", "grade": "E10"}
    session.send("ServiceWorker.deliverPushMessage", {
        "origin": origin, "registrationId": registrations[-1]["registrationId"], "data": json.dumps(payload)
    })
    for _ in range(40):
        if worker.evaluate("self.notes.length"):
            break
        page.wait_for_timeout(50)
    note, = worker.evaluate("self.notes")
    assert note["title"] == payload["title"] and note["opts"]["body"] == payload["body"]
    assert note["opts"]["data"] == {"station": "61401545", "grade": "E10"}

    page.reload()
    expect(button("Alerts")).to_have_attribute("data-active", "true")
    button("Alerts").click()
    expect(watch).to_be_checked()
    button("Close alerts").click()
    page.get_by_label("Fuel grade", exact=True).select_option("U91")
    expect(page.locator(".ft-verdict")).to_be_visible()
    expect(page.get_by_label("Fuel grade", exact=True)).to_have_value("U91")
    button("Alerts").click()
    expect(panel).to_contain_text("Currently following")
    button("Switch alerts here").click()
    expect(panel).to_contain_text("Alerts on · U91")
    button("Turn off alerts").click()
    expect(panel).to_contain_text("Demo alerts are off")
    assert page.evaluate("sessionStorage.getItem('device')") is None
    assert actions.count("save") == 3 and actions.count("remove") == actions.count("test") == 1
    assert not errors, errors
    context.close()
    print(f"Passed push workflow at {width}px")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as data, sync_playwright() as playwright:
        env = dict(os.environ, FUELTIMING_DIR=data, FUELTIMING_MODE="demo", FUELTIMING_DEMO_FAST="0")
        env.pop("QLD_FUEL_TOKEN", None)
        subprocess.run(["npm", "run", "prices:sync"], env=env, check=True)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        server = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start",
                                   "--hostname", "127.0.0.1", "--port", str(port)], env=env)
        try:
            for _ in range(100):
                with socket.socket() as probe:
                    if probe.connect_ex(("127.0.0.1", port)) == 0:
                        break
                time.sleep(.1)
            chromium = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for size in [390, 320, 1366]:
                check(chromium, f"http://127.0.0.1:{port}", size)
            chromium.close()
        finally:
            server.terminate()
            server.wait(timeout=10)
