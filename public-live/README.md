# Public FuelTiming
The GitHub Pages build uses the existing phone UI and historical replay without bundling any live price data or API credentials. It calls the separate Cloudflare Worker at its configured public URL. The Worker polls Queensland's outbound API using a Cloudflare secret, then serves fresh, curated display prices with the licence notices. Browser access does not contact the Queensland API directly.

- Enable GitHub Pages with GitHub Actions as the publishing source.
- Run `npm ci`, `npm run check`, `npm test`, and `node public-live/build.mjs` to build and validate.
- Only the main-branch Actions job deploys. The Worker must separately have valid publisher permission, current licence notices, fresh data, and the public gate enabled.
- Live forecasts and alerts are disabled; the historical replay is separate, and personal logging and manual vehicle setup are stored on the user's device.
- When the notice year changes, verify and update the Worker notice binding. The Worker fails closed if the binding is missing or from another year. No token may be committed to GitHub.
