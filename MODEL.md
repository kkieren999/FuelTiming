# Historical forecasts and evaluation

One TypeScript engine powers the web app and command line. It operates on the same daily closing-price archive described in [DATA.md](DATA.md). Select a Brisbane date to replay a decision as of that evening. The engine only compares prices for the same fuel grade.

## Reproduce the comparison

After `npm ci`, run any of these commands from the project root.

```sh
# All stations, both grades
npm run backtest

# Score decisions in the later months, retaining the earlier training history
npm run backtest -- --from 2026-01-01 --through 2026-11-30

# Freedom Fuels Mt Gravatt, numeric output with ratios in [0, 1]
npm run --silent backtest -- --station 61401545 --grade E10 --json

# Synthetic examples, including a truncated-history test
npm test
```

The command uses the bundled archive. The station flag restricts the results while keeping the wider market available for comparison. Dates use the Brisbane calendar. Both bounds are inclusive. The final three days at the selected cutoff are still awaiting complete outcomes and cannot receive a score.

## What each decision uses

**Market direction.** Each station contributes one valid closing price to the Brisbane median. Among sites with four consecutive closes, count sites that are at least 10¢/L above any of their previous three closes. At least ten comparable sites are required. A rising market needs at least three such increases and at least 5% of sites moving. Otherwise a median down 3¢/L or more in seven days signals a falling market. Over the last 30 available consecutive days, a range of at least 10¢/L and a median within 3¢/L of either extreme marks a low or peak, provided at least seven days are present. The remaining cases are steady or unknown.

**Station behaviour.** Track the fraction of comparable sites at least 10¢/L above their lowest close in the last 14 days. A new episode begins on a rising day after at least 14 days without another rising day, or at the first rising signal. Over the next 14 days, record that fraction on the first day each station meets the three-day rise criterion, including the episode start. Exclude incomplete windows. A completed episode can first affect the next day's profile.

Use the last six completed observations per station. With fewer than two, a station stays unclassified. A station participating in fewer than half its episodes is an infrequent mover. Among participating episodes, use the median fraction already up on its first rise. Below 20% is early, 20% to below 50% is a follower, and 50% or more is late. The historical early movers shown alongside a forecast are the five lowest-ranked early sites by this fraction, excluding the selected site. This describes timing and cannot establish who influenced whom.

**Historical frequencies.** For the selected site, find prior days in the same group. Each day belongs to exactly one group.

- Already up at least 10¢/L from its 14-day low.
- Otherwise, in a rising market, split days by the share already up over 14 days (below 20%, 20% to below 50%, or 50% and above).
- Otherwise, split days by whether the station is within 3¢/L of its 14-day low.

Count how often any close within one, two or three days reached at least 10¢/L above the starting close. Require the entire three-day outcome to be known by the replay cutoff before adding that day to history. With fewer than eight comparable observations the app has insufficient evidence for rates. Windows can overlap, so a group of days may reflect only a few cycles. Even 0% or 100% is a historical observation with uncertainty. These rates have no prospective calibration.

**Buy, wait or monitor.** Both rules require seven consecutive local closes and sufficient regional coverage. The simple spike-and-buy benchmark triggers on rising markets if the site is less than 10¢/L above its 14-day low. The model adds three conditions.

1. The station has no established pattern of infrequent participation.
2. The share of sites already up has reached 60% of the site's typical first-move share. While the site is unclassified, use a 10% market share threshold.
3. Where the site has sufficient examples, at least 10% of comparable observations showed a 10¢/L rise in the next three days.

The model suggests waiting during a falling or near-peak market, provided the driver can safely wait. Other cases prompt monitoring. Wallet offers and fuel locks are hypothetical overlays. The historical scores use pump prices because the archive has no history of individual discounts or eligibility.

## How scores work

- Suppress repeat Buy alerts for the next two closes. Each rule keeps its own cooldown, including when an outcome is subsequently missing. Only alert dates with a complete three-day outcome enter the scores. The dashboard can continue to show Buy on consecutive dates.
- A hit means the price reached at least 10¢/L above the alert's price by the third close. Precision is hits divided by scored alerts. False alerts include smaller rises.
- For each eligible decision day, find the first qualifying future close in its three-day window. Count distinct such dates per station as events. Recall is the fraction of these events matched by an alert. A prolonged upswing can yield several events. No alert can cover more than one, and cooldown keeps two alerts from claiming the same date.
- Lead time is the median number of daily closes to the first qualifying increase among hits. The savings comparison is the mean of day-three price minus alert price across **all** scored alerts. A positive number favours buying at the alert close, a negative one favours waiting. This can be negative even on a hit if a price reverses.
- Across sites, pool alert and event counts before computing ratios and medians. `days` counts eligible station-days. Undefined rates, lead times and savings are returned as null.

## Interpreting results

The rules are exploratory. Thresholds reflect design choices informed by historical Brisbane patterns. The prefix tests check that adding future closes leaves earlier decisions unchanged. The archive can still contain later corrections and cannot reproduce actual report delays, notification delivery or whether the price was attainable by a driver. Nearby sites and overlapping days are highly correlated. Treat the results as descriptive, especially when examples are sparse or market conditions change.

The mean price difference per alert does not measure annual savings. The backtest assumes each eligible alert can be acted on independently and omits travel, fuel remaining, driver schedules and loyalty redemptions. The benchmark may catch more price increases while issuing more false alerts. Compare both precision and recall and validate prospectively before automating notifications.
