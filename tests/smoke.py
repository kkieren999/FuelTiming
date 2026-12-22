"""Optional browser test. Start the app first and pass its URL as the first argument."""
import os
import sys

from playwright.sync_api import expect, sync_playwright


def run(browser, url, width, height):
    page = browser.new_page(viewport={"width": width, "height": height}, locale="en-AU",
                            has_touch=width < 600)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(6000)

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), (width, page.title())

    def nav(name):
        page.locator("nav").get_by_text(name, exact=True).click()
        fits()

    page.goto(url)
    expect(page.locator("h1")).to_contain_text("Freedom Fuels Mt Gravatt")
    expect(page.locator(".hero h2")).to_have_text("Wait to fill up")
    expect(page.locator(".net strong")).to_have_text("197.5¢/L")
    fits()
    page.locator(".date").click()
    page.get_by_text("Mid-Sep 2025").click()
    page.locator("dialog .primary").click()
    expect(page.locator(".hero h2")).to_have_text("Fill up today")
    expect(page.locator(".net strong")).to_have_text("167.9¢/L")
    fits()
    for _ in range(2):
        page.get_by_label("Next day").click()
    expect(page.locator(".net strong")).to_have_text("193.9¢/L")
    page.get_by_text("30D", exact=True).click()
    chart = page.locator(".plot svg")
    chart.focus()
    chart.press("ArrowLeft")
    chart.press("Enter")
    expect(page.locator(".date")).to_contain_text("16 Sept 2025")
    page.locator(".date").click()
    page.get_by_text("Latest", exact=True).click()
    page.locator("dialog .primary").click()

    nav("Backtest")
    expect(page.locator(".stats strong").first).to_have_text("86.67%")
    expect(page.locator(".stats")).to_contain_text("13 of 15 alerts hit")
    page.get_by_role("button",name="Watch",exact=True).click()
    expect(page.locator(".alert-row")).to_have_count(2)
    page.locator(".alert-row").first.click()
    expect(page.locator(".hero .badge")).to_have_text("Watch alert")
    expect(page.locator(".date")).to_contain_text("20 May 2026")
    expect(page.locator(".hero")).to_contain_text("cutting prices")
    expect(page.locator(".notice")).to_have_count(0)
    page.get_by_label("Next day").click()
    expect(page.locator(".hero .badge")).not_to_contain_text("alert")
    page.locator(".return").click()
    expect(page.locator(".alert-row")).to_have_count(2)
    page.get_by_role("button",name="Fill up",exact=True).click()
    expect(page.locator(".alert-row")).to_have_count(15)
    page.get_by_text("Brisbane sample",exact=True).click()
    expect(page.locator(".stats strong").first).to_have_text("75.65%")
    expect(page.locator(".stats")).to_contain_text("96.15%")
    fits()
    page.locator(".alert-row").first.click()
    expect(page.locator(".hero .badge")).to_have_text("Fill up alert")
    page.locator(".return").click()
    page.get_by_text("This station",exact=True).click()
    expect(page.locator(".stats strong").first).to_have_text("86.67%")
    page.get_by_text("2026 only", exact=True).click()
    page.get_by_text("All history", exact=True).click()
    page.locator(".alert-row").first.click()
    page.locator(".return").click()
    expect(page.locator(".date")).to_contain_text("30 Nov 2026")
    page.get_by_text("Change station").click()
    page.locator("dialog .icon-btn").click()

    nav("Wallet")
    page.get_by_role("switch", name="Friends of Freedom").click()
    page.get_by_placeholder("159.9").fill("159.9")
    page.get_by_text("Save simulated lock").click()
    expect(page.get_by_text("Active", exact=True)).to_be_visible()
    page.get_by_text("Mark used / remove").click()
    nav("Overview")
    expect(page.locator(".net strong")).to_have_text("189.5¢/L")
    page.locator(".grade").get_by_text("U91").click()
    expect(page.locator(".net strong")).to_have_text("191.5¢/L")
    page.locator(".vehicle").click()
    page.get_by_text("Add vehicle").click()
    page.get_by_label("Vehicle name").fill("Van")
    page.get_by_label("Tank size").fill("70")
    page.get_by_label("Usual fill").fill("50")
    page.get_by_text("Save and use vehicle").click()
    page.reload()
    expect(page.locator(".vehicle")).to_contain_text("Van")
    expect(page.locator(".fill-row strong")).to_have_text("$95.75")

    nav("Stations")
    page.get_by_label("Sort stations").select_option("price")
    page.get_by_label("Search stations").fill("Liberty Oil Annerley")
    expect(page.locator(".station-row")).to_have_count(1)
    expect(page.locator(".station-row")).to_contain_text("Liberty Annerley")
    page.get_by_label("Search stations").fill("Mount Gravatt")
    page.locator(".station-row .heart[aria-pressed=false]").first.click()
    page.get_by_label("Search stations").clear()
    page.locator(".toolbar .outline").click()
    expect(page.locator(".station-row")).to_have_count(2)
    page.locator(".station-row .station-item").last.click()
    expect(page.locator(".overview")).to_be_visible()
    fits()
    page.locator("h1 button").click()
    page.get_by_label("Search stations").fill("Freedom Fuels Mt Gravatt")
    page.locator("dialog .station-item").first.click()
    page.locator(".grade").get_by_text("E10").click()
    page.locator(".date").click()
    page.locator('dialog input[type="date"]').fill("2025-01-01")
    page.locator("dialog .primary").click()
    expect(page.locator(".no-data")).to_contain_text("No E10 quote")
    fits()
    assert not errors, errors
    page.close()
    print(f"Passed browser workflow at {width} × {height}")


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for size in [(1366, 1020), (390, 844), (320, 710)]:
            run(browser, url, *size)
        browser.close()
