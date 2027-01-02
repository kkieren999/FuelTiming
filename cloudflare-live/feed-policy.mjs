// Separate quote freshness from station-directory freshness. The upstream catalogue
// normally refreshes once per 24 hours; one recovery retry is allowed only for
// unsuccessfully downloaded catalogue parts. A failed refresh can use the last
// validated directory for one extra day plus one hour of scheduling grace.
export const DAY=86_400_000;
export const PRICE_MAX_AGE=30*60_000;
export const CATALOGUE_REFRESH_INTERVAL=DAY;
export const CATALOGUE_RETRY_DELAY=30*60_000;
export const CATALOGUE_MAX_AGE=49*60*60_000;
export function catalogueUsable(at,now){
  return Number.isFinite(at)&&at>0&&Number.isFinite(now)&&now>=at&&now-at<CATALOGUE_MAX_AGE;
}
export function feedValidity(checkedAt,catalogueAt,now){
  if(!Number.isFinite(checkedAt)||checkedAt<=0||checkedAt>now||!catalogueUsable(catalogueAt,now))return 0;
  return Math.max(0,Math.min(checkedAt+PRICE_MAX_AGE,catalogueAt+CATALOGUE_MAX_AGE)-now);
}
