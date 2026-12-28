# FuelTiming phone demo

[Open FuelTiming](https://fueltiming-brisbane.racingelm2048.chatgpt.site)

This private deployment is for testing while Queensland API approval is pending. Sign in with the owner's ChatGPT account. The GitHub repository is public, but the demo requires access. The app uses generated prices and a separate historical archive. It has no Queensland API credentials.

## Phase 8 — personal timing and My Fuel Card

In Dashboard, use **Set waiting limit** and confirm your actual safe waiting range. **Try sample routine** loads a separate fictional card; tap the plus stamp to log genuine visits. History and optional paid price/litres stay on this device. Sample mode is not saved into real history. The dashboard uses the frozen Phase 6 price model and Phase 9 timing policy; real timing scores remain unscored until verified matching pump windows exist. See [PHASE8.md](PHASE8.md) for testing and limitations.

## Queensland coverage

Use the fuel picker on Dashboard, Stations, Cycle or Wallet. The demo remembers your choice on this device. It covers E10, Unleaded 91, Premium 95/96, Premium 98, Diesel, Premium diesel, LPG, E85 and Opal. Each station appears only for products with a valid report in the [historical catalogue](DATA.md). Current trading status and fuel availability are unverified. A favourite stays saved if you choose a product that station never reported.

Use the four-corners map control to fit all stations for the selected fuel. With a search active it fits the matching stations. Search by suburb, station, postcode or major city. City shortcuts use groups of postcodes rather than official boundaries. At statewide zoom, nearby dots share space and more appear as you zoom in. The five price labels and three cards still use all visible stations.

For a regional example, [open Caltex Camooweal with Opal](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?station=61470160&grade=Opal) or search for **Cairns** with Diesel selected. The dashboard shows the station logo where available and initials otherwise. For stations outside the model area or fuels beyond E10 and U91, it compares pump prices with the same fuel’s Queensland median. Forecasts and alerts stay within the original Brisbane sample. The historical replay is unchanged.

## Try the mobile dashboard

1. In [Stations](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?tab=stations), pan or zoom the map. The five cheapest stations in view show a logo and price. The first three have green, blue and purple labels that match the three cards. Tap any dot or label to put that station in the first slot. The two other cards show the cheapest remaining stations. Tap **×** to clear the selection. Drag the panel down to hide it. Tap **Show stations**, pull the handle up or select a pin to restore it. Open **Wallet → My discounts** and switch on **Friends of Freedom**. Return to **Stations** and search for **Freedom Mt Gravatt** to check the 8¢/L discount. Tap its card to see the fill cost and savings or refresh prices. Tap the star beside a price to set your **Dashboard** favourite. The filled star marks the one saved station. Tap it again to clear it, or tap a different star to switch. **Undo** is available for six seconds. Opening a card or selecting a map pin leaves your favourite unchanged. Distances are straight lines from your favourite.

   Open **Dashboard** and check the station name, 7-day outlook and fill cost. Refresh the page to check that your choice persists in this browser. If you cleared the star, the dashboard will invite you to choose a station. Alert subscriptions stay on their existing station and grade until you change them with the bell.
2. In [Cycle](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?tab=cycle), compare the selected station with the simulated Queensland median for the same fuel. Drag the slider to inspect a day. The 90-day view starts with 80 days and grows as the demo runs. A gap means the price was unavailable.
3. Manage discounts in **Wallet**. Station cards and pins show the resulting prices automatically. Offers start disabled on a fresh device. An eligible 7-Eleven Fuel Lock competes with other 7-Eleven offers. The lowest eligible price wins. The [offer rules](OFFERS.md) assume the station participates. Forecasts and price history still use pump prices.
4. In **Settings**, change the fill size, grade and savings threshold. Dashboard suggestions compare discounted alternatives within 5 km, before travel costs. Optional home and work suburbs are shortcuts to station search. These preferences stay in the current browser.

MapLibre displays a light OpenFreeMap street map by default. Opening Stations requests tiles for the viewed area from the map provider. If the map fails to load, you can retry or search for a station. The panel shows up to three matching results. For Geoapify, choose **Settings → Street map → Use Geoapify** and enter a browser key restricted to the demo origin. The app keeps the key in memory until reload and uses it for Geoapify requests. Keep keys out of GitHub.

## Try a lock-screen alert

1. Open the link in your phone’s browser outside any in-app browser. On [iPhone or iPad with iOS or iPadOS 16.4 or newer](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), use Safari’s Share → Add to Home Screen, then launch the icon. Sign in again if asked. On Android, use Chrome and allow site notifications.
2. Start with Freedom Fuels Mt Gravatt and E10. Tap the **Alerts** bell, select a 1–5 day outlook, include **Watch** if desired and choose **Turn on background alerts** (or re-enable an older subscription). Allow the browser prompt. Saving can send a fresh model fill-up signal immediately. The opt-in lasts 24 hours.
3. Select **Smart test in 10 seconds** and lock your phone as soon as the app confirms the request. The server evaluates the actual frozen timing model at delivery time and sends a labelled simulation test describing that result, including Watch when no fill-up signal qualifies. **Test in 10s** tests transport only; **Send test** sends immediately. All tests share a 30-second cooldown. Tap the notification to reopen its station and grade.
4. To switch, choose another station or grade, open **Alerts** and choose **Switch alerts here**. To stop, select **Turn off alerts**. Removing or changing the subscription before the timer fires cancels the queued test.

Check site permissions, OS notification settings, Focus and network connectivity if delivery fails. The push provider, device and network control the final delivery time. A test marked queued or accepted does not prove the phone displayed it. The notification may display a station and grade on the lock screen.

## How the hosted demo works

The phone link serves a separate HTTPS Worker deployment of this repository. GitHub Pages can serve static files but cannot sign and send these notifications. A GitHub commit alone does not update the hosted version. The standard [Next.js app and continuous worker](LIVE.md) still work as before.

- **Prices.** The browser starts on simulated Day 80 and advances one day every five minutes. After Day 112 it restarts the 33-day sequence. A seven-day cookie anchors the replay so the server and the phone can advance the same simulated closes while the phone is locked. The median excludes stock-outs. Statewide history is simulated from the same clock. The Brisbane forecast uses the frozen Phase 6 model; the separate historical alert log still shows its original seven-day rules. Open **Replay** for historical data.
- **Background behaviour.** The private Site's linked scheduled job invokes the authenticated shared dispatcher even with the tab closed. An open board can also invoke the same idempotent checker. A new model fill-up signal, optional Watch transition, or review of an explicitly shared timing check can notify. The dispatcher evaluates only the current simulated close; it does not send missed historical alerts. The alert dialog shows the last scheduled run. See [Phase 10](PHASE10.md) for the schedule and fast tests.
- **Privacy.** Background opt-in stores the browser subscription encrypted in D1 using a domain-separated key derived from the server-only VAPID private key. The optional timing snapshot contains the confirmed limit and at most nine refill timestamps, never a rego, prices, litres or address history. Monitoring expires after 24 hours; encrypted data is cleared on expiry or removal. Legacy subscriptions must re-enable explicitly. Keep the Site owner-only. No credentials or browser subscription data belong in this repository.

## Build and verify

Use Node.js 22.13 or newer. Run commands from the repository root.

```sh
npm ci
npm run check
npm test
npm run demo:build
node hosted/verify.mjs
```

The build bundles the React screens, assets, demo forecasts and archive into `dist/server/index.js`. The Worker expects a D1 binding named `DB`, the ordered migrations under `drizzle/` and a stable Web Push key pair in `DEMO_VAPID_PUBLIC_KEY` and `DEMO_VAPID_PRIVATE_KEY`. Install both through the hosting provider's secret settings. Keep this deployment separate from any future live feed. Run `npm run db:generate` only after a schema change.

For local development of this bundle, run `node --import tsx hosted/preview.ts` after building. The preview uses temporary keys and an in-memory database. Use the regular `npm run demo` for a persistent local simulation.
