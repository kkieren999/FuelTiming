# Seven-day fuel alerts

FuelTiming asks whether the price at one station will rise by at least 10¢/L within a week. It first schedules the same alerts as the original model. It then labels each one **Fill up** or **Watch** using prices available by that evening. This keeps the station and date identical when comparing the two approaches.

Historical replay and the command line use the same [Brisbane archive](DATA.md). All price comparisons use the selected fuel grade. Wallet offers and fuel locks only affect the cost calculator and station rankings.

## Tracking new predictions

The [price board](LIVE.md) runs the same scheduling and classification rules on a separate history for each source. The simulation generates prices and stock-outs from the station ID, grade and day. It supplies no alert labels. Queensland mode starts its own history from accepted observations. It treats intraday signals as provisional and records the final eligible snapshot just before Brisbane midnight on the first successful poll of the following day.

The log preserves the decision, reason and price at the time of the call. A published Fill up or Watch alert reserves its slot even if the station catalogue changes. After seven days the worker checks the original price against each subsequent close. A rise of at least 10¢/L on any of those days counts as a hit, even if the price later falls. Missing closes leave the result incomplete. **Hits kept** divides Fill up hits by all hits across both tiers. Only completed weeks enter the percentages. The simulation, Queensland observations and historical backtest have separate scores.

## Reproduce the results

Run these commands from the project root after `npm ci`.

```sh
# All stations and both grades
npm run backtest

# Keep the full history but score alerts in 2026 only
npm run backtest -- --from 2026-01-01 --through 2026-11-30

# Summary or individual alerts for Freedom Fuels Mt Gravatt
npm run --silent backtest -- --station 61401545 --grade E10 --json
npm run --silent backtest -- --station 61401545 --grade E10 --json --audit

# Original three-day model and simple benchmark
npm run backtest -- --legacy
```

The station option limits the report while keeping the whole market available for comparison. Dates are inclusive Brisbane calendar dates. The last seven days up to and including `--through` cannot yet have seven subsequent closes. Earlier alerts with any missing close in their outcome window are also unscored.

## How alerts get scheduled

**Market movement.** A site has risen if its latest close is at least 10¢/L above its lowest close over four consecutive days including today. The share of sites meeting this test among sites with all four closes is called *breadth*. A rising market requires at least ten comparable sites, at least three that have risen and breadth of at least 5%.

**Station behaviour.** The original model also tracks how many comparable sites are at least 10¢/L above their recent low, looking back up to 14 consecutive closes including today. A rising day begins a new episode if it is the first or follows at least 14 days without a rising day. From the start through 14 days later, the model records the market share already up on the first day each site meets the four-close rise test. It excludes incomplete histories. An episode can affect decisions from the day after it finishes.

The model uses each site's last six completed observations. Fewer than two leaves it unclassified. Participating in fewer than half makes it an infrequent mover. For the remaining sites, the median share already up at the first move determines the role. Below 20% is early, 20% to below 50% is a follower and 50% or more is late. The five earliest other sites shown in the app describe timing. They cannot establish which stations influenced others.

**Three-day history.** The original signal still uses short-term behaviour. For a site near its low in a rising market, the model groups earlier days by the share already up over 14 days (below 20%, 20% to below 50%, or at least 50%). Only examples with a complete three-day outcome known by the decision date count. The one-, two- and three-day figures describe how often the price rose at least 10¢/L within each period. They are separate from the seven-day alert scores.

**Original schedule.** On a rising day, a site needs at least seven consecutive closes and a price less than 10¢/L above its 14-day low. The model then checks three conditions.

1. The station is not an infrequent mover.
2. The share already up reaches 60% of the site's typical first-move share. For an unclassified station the threshold is 10% of comparable sites.
3. If at least eight similar days have complete outcomes, at least 10% of them must have seen a qualifying rise within three days.

After an alert the next two dates are skipped for that station and grade. Both tiers use this same cooldown. A Watch alert still starts it, even if a missing future price later prevents scoring. The earliest next alert is three days later.

## How the two tiers work

A scheduled alert becomes **Watch** if any of the following checks applies, unless the nearby stations give the strong confirmation described below. All other scheduled alerts remain **Fill up**.

| Check | When it applies |
| --- | --- |
| No higher price to point to | The station is flat or down from seven days ago and no valid current price in the sample is at least 10¢/L above it. |
| The rise is fading | At least half of currently priced sites are 10¢/L or more above their 14-day low, and the share down at least 10¢/L from their four-day high is at least one third of breadth. |
| Consistently cheap station | The station is flat or down from seven days ago. On at least 11 of the last 21 days, including today in the window, it was at least 6¢/L below that day's Brisbane 25th percentile. All 21 closes are required. |
| Little evidence of a local rise | The station is unclassified, the Brisbane median fell at least 3¢/L over the week, more sites cut than raised prices since yesterday, breadth is below 10% and at least two of the ten nearest stations cut prices since yesterday. |

For the fading-rise check, both shares use all sites with a valid price today. The 14-day low and four-day high include today and ignore missing closes. Breadth still requires four valid closes. A comparison with a week ago or yesterday requires prices on both dates. The 25th percentile is the price one quarter of the way up the sorted list of valid prices, interpolating between neighbours.

**Nearby confirmation overrides all four checks.** Use the ten closest other stations with a current price, by straight-line distance. At least three must pass the four-close rise test and the median price of the whole group must be at least 10¢/L above the selected station. When both conditions hold, the alert stays Fill up.

## Reading the scores

A **hit** means any of the next seven daily closes reaches at least 10¢/L above the alert price. A smaller rise or an unchanged price counts as a miss. Precision is hits divided by scored alerts. Hit retention is the share of original hits kept as Fill up on the exact same station and date.

| E10 alert dates | Original hits / alerts | Fill up hits / alerts | Original hits retained |
| --- | ---: | ---: | ---: |
| 2025 | 1,352 / 2,176 | 1,305 / 1,734 | 96.5% |
| 2026 through November | 806 / 1,267 | 770 / 1,009 | 95.5% |
| Full archive | 2,158 / 3,443 | 2,075 / 2,743 | 96.15% |

These rows group alerts by date using the full archive. A late December 2025 alert can use January 2026 closes for scoring. Setting `--through 2025-12-31` instead would leave the final week unscored.

Several alerts can lead to the same rise. Counting each station and first qualifying future date once, Fill up matched **1,418 of the 1,460** distinct E10 rises that Original matched. This measures coverage of the original hits. Other price rises may have had no alert at all.

Lead time is the median number of days until the first qualifying rise among hits. The savings estimate averages the day-seven price minus the alert price across all scored alerts, including misses. Positive values favour buying at the alert close. A price can rise and then fall, so even a hit can have negative savings.

At Freedom Fuels Mt Gravatt, 13 of 15 E10 Fill up alerts hit, including 15 September 2025. The two Watch alerts, on 30 January 2025 and 20 May 2026, both missed. See the [grade comparison](README.md#how-useful-were-the-warnings) for pooled E10 and U91 results.

## Limits

The replay uses past and current prices to make each decision, but we used both years, including later dates, to tune the rules. The 2026 results are therefore descriptive. Independent validation needs new observations after the rules are fixed. Nearby stations move together and seven-day windows can overlap, so many alerts can reflect one price cycle.

A daily close may carry forward a previous report. The archive cannot reconstruct every intraday move, reporting delay or price a driver could obtain. A hit does not guarantee savings. The price can fall again before the seventh day, and actual purchases, travel costs and individual discounts are unknown.
