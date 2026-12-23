# FuelTiming Wallet

These scenarios apply a **23 December 2026** snapshot of offer rules to a hypothetical purchase of 5–100 litres. The phone demo uses simulated prices. The Brisbane replay uses historical E10 and U91 pump prices. It does not include a driver's memberships, redemptions or historical retailer participation.

When you enable an offer, you assume you already qualify, have a valid voucher or barcode, have no prior redemptions preventing this purchase and can redeem at this site. The engine recognises networks from station names and brands. A match cannot confirm that a particular site accepts the offer. Site names can reflect a later rebrand. Check the provider's app or site before relying on a discount.

## Fuel coverage

The simulator assumes petrol and diesel discounts apply to E10, U91, premium petrol and both diesel categories at participating sites. The combined 95/96 category uses the 95 rate. Premium diesel uses the diesel rate. These are estimates. Eligibility for each product and site needs confirmation with the retailer. The only LPG discount modelled is RACQ at Caltex. The demo makes no discount assumptions for E85 or Opal and disables Fuel Lock for these products and LPG.

## Rules used in the calculator

| Offer and source | Assumption for this fill |
| --- | --- |
| [Friends of Freedom](https://www.freedomfuels.com.au/friends-of-freedom/) | 10¢/L on premium 95 and 98, 8¢/L on E10, U91 and diesel at participating Freedom Fuels. Show your member card. Limit one transaction of up to 120 L per day. |
| [Linkt Rewards](https://www.linkt.com.au/legal/rewards/7-eleven/brisbane) | 6¢/L at 7-Eleven with the Linkt app barcode. Eligible personal accounts, 2–120 L per transaction, twice per 24 hours. |
| [Budget Direct](https://www.budgetdirect.com.au/existing-customers/fuel-rewards.html) | 6¢/L at 7-Eleven with an eligible in-store barcode. Up to 100 L per transaction, twice daily. |
| [RACQ](https://www.racq.com.au/car/queensland-fuel-prices) | 4¢/L with a member card at participating [Caltex](https://www.racq.com.au/membership/benefits-and-discounts/car-and-fuel/caltex) and Pacific Fuel Solutions stations. |
| Everyday Rewards at [Ampol Foodary](https://www.ampol.com.au/convenience/everyday-rewards) and [EG Ampol](https://eg-australia.com/rewards/) | 4¢/L with a valid Woolworths voucher from an eligible $30 purchase within 28 days. Generic Ampol locations are excluded. |
| [Origin Energy](https://www.originenergy.com.au/terms-and-conditions/origin-fuel-offer-terms-and-conditions/) | 4¢/L at eligible EG stations, once a day up to 150 L. With a Woolworths voucher, Origin contributes 2¢/L and the voucher contributes 4¢/L for **6¢/L total**. This is the only combination modelled. |
| [Coles fuel docket](https://www.reddyexpress.com.au/fuels/digital-fuel-docket) | 4¢/L at Reddy Express, including the historical Coles Express label. Requires an eligible $30 supermarket purchase and selection of the cash discount. Other Shell sites are excluded. |

## [My 7-Eleven Fuel Price Lock](https://www.7eleven.com.au/my-7-eleven/my-7-eleven-faqs.html)

An unused lock applies to one fill of the chosen grade, up to 150 L. The simulator uses Brisbane calendar dates. A lock starting 30 December covers 30 December to 5 January inclusive. The actual expiry includes a time of day in the provider's app.

The lock saves the smaller of 25¢/L and the amount by which the pump price exceeds the locked price. For a 159.9¢/L lock and a 199.9¢/L pump price the driver pays 174.9¢/L. If the pump price is already cheaper, the lock offers no savings.

At 7-Eleven the engine chooses a single option. A recurring offer wins ties to preserve the lock. Linkt wins ties with Budget Direct. Present only the chosen barcode, since scanning an active lock can override another offer.

Every preview is a separate what-if calculation. Comparing stations or dates never creates, redeems or consumes a real lock. Remove a used lock or voucher from the scenario. The app does not connect to provider accounts or check balances. Estimates exclude detours, membership fees, points and new shop purchases.
