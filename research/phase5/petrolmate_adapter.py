"""Offline, permission-gated normalization of the documented PetrolMate area schema.

This module does NOT call, scrape, poll, or store responses from PetrolMate.
It accepts a supplied JSON payload only after an operator confirms the data
provider's written authorization. The current source is not enabled.
"""
from datetime import datetime,timezone
from decimal import Decimal,InvalidOperation
import math
from zoneinfo import ZoneInfo
FUEL_MAP={"ULP":"U91","E10":"E10","PULP95":"P95","PULP98":"P98",
          "DIESEL":"Diesel","PDIESEL":"PremiumDiesel","LPG":"LPG"}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def stamp(value,verified_source_timezone):
    if not isinstance(value,str) or not value:return None,"missing"
    try:t=datetime.fromisoformat(value.replace("Z","+00:00"))
    except ValueError:return None,"invalid"
    # The published example does not specify an offset. Never silently guess.
    if t.tzinfo is None:
        if not verified_source_timezone:return None,"timezone_unverified"
        t=t.replace(tzinfo=ZoneInfo(verified_source_timezone))
    return t.astimezone(timezone.utc),"verified"

def normalize_area(payload, *, fetched_at, written_authorization=False, verified_source_timezone=None, official_id_map=None):
    if not written_authorization:
        raise PermissionError("PetrolMate permission not confirmed; integration disabled")
    require(isinstance(fetched_at,datetime) and fetched_at.tzinfo is not None,"fetch timestamp requires timezone")
    require(isinstance(payload,dict) and payload.get("success") is True,"unsuccessful provider response")
    stations=payload.get("stations")
    require(isinstance(stations,list) and len(stations)<=50,"invalid area station array")
    require(payload.get("count",len(stations))==len(stations),"response count mismatch")
    official_id_map=official_id_map or {}
    seen=set();rows=[]
    for s in stations:
        require(isinstance(s,dict),"invalid station")
        require(isinstance(s.get("id"),(str,int)) and str(s["id"]).strip(),"missing provider station ID")
        sid=str(s["id"]);require(sid not in seen,"duplicate provider station");seen.add(sid)
        if s.get("state")!="QLD":continue
        lat=float(s["lat"]);lng=float(s["lng"])
        require(math.isfinite(lat) and math.isfinite(lng) and -90<=lat<=90 and -180<=lng<=180,"invalid geometry")
        require(isinstance(s.get("fuels"),list),"missing fuel array")
        fuel_seen=set()
        for f in s["fuels"]:
            code=f.get("type");grade=FUEL_MAP.get(code)
            if not grade:continue
            require(grade not in fuel_seen,"duplicate station fuel");fuel_seen.add(grade)
            try:price=Decimal(str(f.get("price")))
            except (InvalidOperation,ValueError):raise ValueError("invalid cents/L")
            if not price.is_finite() or not (0<price<=1000):continue
            t,status=stamp(f.get("updated"),verified_source_timezone)
            age=(fetched_at.astimezone(timezone.utc)-t).total_seconds() if t else None
            if age is not None and age< -300:status="future_timestamp"
            official=official_id_map.get(sid)
            # Provider station ID and government ID never assumed identical.
            rows.append({"source":"PetrolMate","source_station_id":sid,
                "official_station_id":str(official) if official else None,
                "station_name":s.get("name"),"brand":s.get("brand"),"address":s.get("address"),"suburb":s.get("suburb"),
                "lat":lat,"lng":lng,"grade":grade,"price_cpl":float(price),
                "source_updated_raw":f.get("updated"),"source_updated_utc":t.isoformat() if t else None,
                "retrieved_utc":fetched_at.astimezone(timezone.utc).isoformat(),"timestamp_status":status,
                "quote_age_seconds":age,"eligible_for_research_crosscheck":bool(official and status=="verified"),
                "forecast_ready":False})
    return rows
