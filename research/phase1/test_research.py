import unittest
import tempfile
from pathlib import Path
import numpy as np
import pandas as pd
from prepare import parse_month,close_events,panels,REGIONS
from analyse import forward,roll,episode_starts,outcome_stats,policy_stats

class ResearchTests(unittest.TestCase):
    def test_forward_windows_require_complete_prices_and_exclude_today(self):
        p=np.array([100,90,110,80,np.nan,150,160],dtype=np.float32)[:,None]
        low,high=forward(p,2)
        np.testing.assert_allclose(low[:,0],[90,80,np.nan,np.nan,150,np.nan,np.nan],equal_nan=True)
        np.testing.assert_allclose(high[:,0],[110,110,np.nan,np.nan,160,np.nan,np.nan],equal_nan=True)
        # Full windows require a valid decision close too.
        self.assertEqual(outcome_stats(p,low,high,np.ones_like(p,dtype=bool))["n"],2)
    def test_trailing_min_uses_past_only(self):
        p=np.array([120,110,100,130,1],dtype=np.float32)[:,None]
        np.testing.assert_allclose(roll(p,3,"min")[:4,0],[np.nan,np.nan,100,100],equal_nan=True)
    def test_csv_timestamp_and_stockout(self):
        data=("SiteId,Site Name,Site Brand,Sites Address Line 1,Site Suburb,Site State,Site Post Code,"
              "Site Latitude,Site Longitude,Fuel Type,Price,TransactionDateutc\n"
              "01,Servo,Brand,Road,City,QLD,4000,-27.5,153.0,e10,9999,31/01/2020 17:00\n"
              "01,Servo,Brand,Road,City,QLD,4000,-27.5,153.0,e10,899,01/02/2020 00:00\n")
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"month.csv";path.write_text(data)
            ev,q=parse_month(path,"2020-02")
            self.assertEqual(q["out_of_month_rows"],0)
            self.assertEqual(q["stockout_rows"],1)
            self.assertEqual(ev.day.iloc[0],pd.Timestamp("2020-02-01"))
            self.assertEqual(ev.price.tolist(),[0,899])
    def test_conflicting_last_minute_breaks_price_and_region_gap(self):
        dates=pd.date_range("2024-01-01",periods=7)
        ev=pd.DataFrame({"site":["a"]*5,"grade":["E10"]*5,"region":["Brisbane"]*5,
             "stamp":[dates[0],dates[1],dates[1],dates[3],dates[6]],"day":[dates[0],dates[1],dates[1],dates[3],dates[6]],
             "price":[1500,1600,1700,1300,1200],"name":["servo"]*5})
        _,daily,conflict,_=close_events(ev);self.assertEqual(conflict,2)
        coverage=pd.DataFrame(True,index=dates,columns=REGIONS)
        coverage.loc[dates[4],"Brisbane"]=False
        _,price,_,_=panels(daily,"E10",dates,coverage,30)
        np.testing.assert_allclose(price[:,0],[150,np.nan,np.nan,130,np.nan,np.nan,120],equal_nan=True)
    def test_stockout_and_stale_no_backward_fill(self):
        dates=pd.date_range("2024-01-01",periods=5)
        daily=pd.DataFrame({"site":["a"],"grade":["E10"],"region":["Brisbane"],"price":[1000],"day":[dates[1]]})
        coverage=pd.DataFrame(True,index=dates,columns=REGIONS)
        _,price,_,_=panels(daily,"E10",dates,coverage,1)
        np.testing.assert_allclose(price[:,0],[np.nan,100,100,np.nan,np.nan],equal_nan=True)
    def test_episode_separation(self):
        b=np.zeros(40);b[[1,2,16,32]]=.15
        self.assertEqual(episode_starts(b,np.full(40,30),np.full(40,5)),[1,32])
    def test_purchase_policy_forces_buy_by_deadline(self):
        p=np.array([140,130,125,180,190],dtype=np.float32)[:,None]
        low,_=forward(p,3)
        mask=np.zeros_like(p,dtype=bool);mask[0]=True
        signal=np.zeros_like(mask);signal[2]=True
        out=policy_stats(p,low,np.array([3,4,5,6,0]),signal,mask,3)
        self.assertEqual(out["Market breadth rule"]["mean_paid"],125)
        self.assertEqual(out["Market breadth rule"]["mean_regret"],0)
        self.assertEqual(out["Wait for Mon/Tue"]["mean_paid"],180)
        self.assertEqual(out["Wait for Mon/Tue"]["expensive_mistake10"],1)

if __name__=="__main__":unittest.main()
