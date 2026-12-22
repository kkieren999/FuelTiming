"""Run against npm run demo with Playwright installed. No external feed required."""
import os
import sys

from playwright.sync_api import expect, sync_playwright


def check(browser, url, width, height):
    page = browser.new_page(viewport={"width": width, "height": height}, locale="en-AU",
                            timezone_id="America/New_York", has_touch=width < 600)
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda req: errors.append(req.url) if "fuelpricesqld.com.au" in req.url else None)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), width

    page.goto(url)
    expect(page.locator(".demo")).to_contain_text("Simulated prices")
    expect(page.locator("h1")).to_contain_text("Freedom Fuels Mt Gravatt")
    expect(page.locator(".price-hero")).to_contain_text("AEST")
    expect(page.locator(".price-result")).to_have_count(15)
    expect(page.locator(".price-hero")).to_contain_text("E10 pump price")
    fits()
    page.get_by_label("Litres to fill").press("ArrowRight")
    expect(page.locator(".fill-row")).to_contain_text("46 L")
    button("U91").click()
    expect(page.locator(".price-hero")).to_contain_text("U91 pump price")
    button("2 km").click()
    expect(page.locator(".price-list")).to_contain_text("Within 2 km")
    page.get_by_label("Sort price results").select_option("distance")
    expect(page.locator(".price-result").first).to_be_visible()
    distance = [float(v.split()[0]) for v in page.locator(".away").all_text_contents()]
    assert distance == sorted(distance)
    button("Change station").click()
    search = page.get_by_label("Search for a station")
    expect(search).to_be_focused()
    search.fill("unknown-town-zzzz")
    expect(page.locator(".empty")).to_contain_text("No matches")
    search.fill("4122")
    expect(page.locator(".price-result").first).to_contain_text("4122")
    fits()
    other = page.locator(".price-result").filter(has_not_text="Freedom Fuels Mt Gravatt").first
    name = other.locator("strong").first.inner_text()
    other.click()
    expect(page.locator("h1")).to_have_text(name)
    expect(search).to_have_value("")
    page.reload()
    expect(page.locator("h1")).to_have_text(name)
    expect(page.locator(".price-hero")).to_contain_text("U91")
    button("Refresh prices").click()
    expect(button("Refresh prices")).to_be_enabled()
    page.get_by_role("link", name="Replay", exact=True).click()
    expect(page.locator(".date")).to_contain_text("Replay")
    fits()
    page.get_by_role("link", name="Prices", exact=True).click()
    expect(page.locator(".demo")).to_be_visible()
    expect(page.locator(".price-hero")).to_be_visible()

    # A tab must stop displaying prices when the existing snapshot expires,
    # even before another refresh. The following fixture is local to this tab.
    def expiring(route):
        body = route.fetch().json()
        body["validForMs"] = 600
        route.fulfill(json=body)

    page.route("**/api/prices*", expiring)
    button("Refresh prices").click()
    expect(page.locator(".board-message")).to_contain_text("overdue")
    expect(page.locator(".price-result")).to_have_count(0)
    expect(page.locator(".price-hero")).to_have_count(0)
    page.unroute("**/api/prices*")
    button("Refresh prices").click()
    expect(page.locator(".price-hero")).to_be_visible()
    assert not errors, errors
    page.close()
    print(f"Passed price board workflow at {width} × {height}")


if __name__ == "__main__":
    base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
    with sync_playwright() as p:
        chromium = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for size in [(1366, 1020), (390, 844), (320, 710)]:
            check(chromium, base, *size)
        chromium.close()
