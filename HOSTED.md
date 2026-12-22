# FuelTiming phone demo

[Open FuelTiming](https://fueltiming-brisbane.racingelm2048.chatgpt.site)

This private deployment is for testing while Queensland API approval is pending. Sign in with the owner's ChatGPT account. The GitHub repository is public, but the demo requires access. The app uses generated prices and a separate historical archive. It has no Queensland API credentials.

## Try a lock-screen alert

1. Open the link in your phone’s browser outside any in-app browser. On [iPhone or iPad with iOS or iPadOS 16.4 or newer](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), use Safari’s Share → Add to Home Screen, then launch the icon. Sign in again if asked. On Android, use Chrome and allow site notifications.
2. Start with Freedom Fuels Mt Gravatt and E10. Select **Alerts**. Include **Watch** if desired, then select **Turn on alerts** and allow the browser prompt. Saving can send the current simulated forecast immediately.
3. Select **Test in 10 seconds** and lock your phone as soon as the app confirms the request. The server will attempt one Web Push delivery. Tap it to reopen the matching station and grade. The separate **Send test** button sends immediately. The two tests share a 30-second cooldown.
4. To switch, choose another station or grade, open **Alerts** and choose **Switch alerts here**. To stop, select **Turn off alerts**. Removing or changing the subscription before the timer fires cancels the queued test.

Check site permissions, OS notification settings, Focus and network connectivity if delivery fails. The push provider, device and network control the final delivery time. A test marked queued or accepted does not prove the phone displayed it. The notification may display a station and grade on the lock screen.

## How the hosted demo works

The phone link serves a separate HTTPS Worker deployment of this repository. GitHub Pages can serve static files but cannot sign and send these notifications. A GitHub commit alone does not update the hosted version. The standard [Next.js app and continuous worker](LIVE.md) still work as before.

- **Prices.** The browser starts on simulated Day 80 and advances one day every five minutes. After Day 112 it restarts the 33-day sequence. A short-lived cookie records the playback position. The forecast uses the same logic as the standard demo. Open **Replay** for historical data.
- **Background behaviour.** With the price board open, the app checks the saved station on each new simulated close. The server sends eligible alerts and suppresses duplicates. The delayed test runs after the tab closes using the Worker's background execution window. This hosted version has no continuous scheduler for forecast checks while the app is closed.
- **Privacy.** The server stores an opaque subscription identifier and preferences in D1. It uses the endpoint and browser keys in memory for each request. Push keys are private runtime settings. Keep the site owner-only. No credentials or browser subscription data belong in this repository.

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
