"""Synthetic mechanics tests; no actual PetrolMate network request."""
import unittest
from types import SimpleNamespace
from datetime import datetime,timezone
import numpy as np,pandas as pd
from personalized import local_cohort,station_features,cycle_history,route,correct_site
from petrolmate_adapter import normalize_area
from direct_cost import wait_outcome,target,act

def fake(p):
    names=np.array(["local_min_gap","local_count","own_cheap_share_180","local_breadth","own_above_low_7"])
    X=np.zeros(p.shape+(len(names),),np.float32)
    for i in range(p.shape[2]):
        peers=np.delete(p,i,axis=2)
        X[:,:,i,0]=np.nanmin(peers,axis=2)-p[:,:,i]
        X[:,:,i,1]=np.isfinite(peers).sum(2)
    X[...,2]=.25;X[...,3]=.15
    return SimpleNamespace(p=p,X=X,names=names,dates=pd.date_range("2023-01-01",periods=p.shape[1]),shape=p.shape)
class PersonalTest(unittest.TestCase):
    def test_cheap_min_support_and_threshold(self):
        p=np.full((2,180,8),180,np.float32)
        p[:,:,0]=170;p[:,:,1]=172;p[:,:,2]=175
        d=fake(p);c=local_cohort(d)
        self.assertFalse(c["primary"][0,58,0])
        self.assertTrue(c["primary"][0,59,0])
        self.assertTrue(c["strict"][0,179,0])
        self.assertTrue(c["primary"][0,179,1])
        self.assertFalse(c["primary"][0,179,2])
    def test_causal_station_features(self):
        rng=np.random.default_rng(25)
        p=(170+rng.normal(0,3,size=(2,240,8)).cumsum(1)).astype(np.float32)
        p[:,90:,0]+=20
        d=fake(p);c=local_cohort(d);x=station_features(d,c)
        short=fake(p[:,:150]);cs=local_cohort(short);xs=station_features(short,cs)
        np.testing.assert_array_equal(c["primary"][:,:150],cs["primary"])
        np.testing.assert_allclose(x[:,:150],xs,rtol=1e-6,atol=1e-6,equal_nan=True)
        p[:,150:]+=40;changed=fake(p);xc=station_features(changed,local_cohort(changed))
        np.testing.assert_allclose(x[:,:150],xc[:,:150],rtol=1e-6,atol=1e-6,equal_nan=True)
    def test_history_gap_and_completion(self):
        p=np.array([[150],[150],[175],[175],[170],[170],[195],[195],[np.nan],[180],[180],[205]],np.float32)
        h=cycle_history(p)
        self.assertTrue(np.isnan(h[2,0,1]));self.assertEqual(h[6,0,1],4)
        self.assertTrue(np.isnan(h[9,0,0]))
        self.assertEqual(h[11,0,1],4) # incomplete interval discarded
    def test_personalised_route_deadline(self):
        p=np.array([[[170.],[160.],[220.],[165.]]],np.float32)
        z=SimpleNamespace(p=p);shape=(7,)+p.shape
        b={"save":np.ones(shape,np.float32)*.9,"rise":np.zeros(shape,np.float32)}
        alt={"save":np.zeros(shape,np.float32),"rise":np.ones(shape,np.float32)}
        cheap=np.zeros(p.shape,bool)
        paid,delay=route(z,b,alt,cheap,1,[0,1,3]);self.assertEqual(delay[0,0,0],1)
        cheap[0,0,0]=True
        paid,delay=route(z,b,alt,cheap,1,[0,1,3]);self.assertEqual(paid[0,0,0],170);self.assertEqual(delay[0,0,0],0)
    def test_direct_cost_one_step_target(self):
        p=np.array([[[170.],[165.],[215.],[160.]]],np.float32)
        z=SimpleNamespace(p=p,shape=p.shape)
        teacher={h:(p.copy(),np.zeros(p.shape,np.int8)) for h in range(8)}
        wp,wd=wait_outcome(z,teacher,1)
        self.assertEqual(wp[0,0,0],165);self.assertEqual(wd[0,0,0],1)
        self.assertEqual(target(z,teacher,1)[0,0,0],-5)
        self.assertEqual(target(z,teacher,1)[0,1,0],60)
        pred=np.zeros((7,)+p.shape,np.float32);cheap=np.ones(p.shape,bool)
        pred[:,0,0,0]=2
        out=act(z,teacher,pred,cheap,1.0)
        self.assertEqual(out[3][0][0,0,0],170)
        self.assertEqual(out[3][1][0,0,0],0)
    def test_site_calibration_zero_and_monotonic(self):
        v=np.broadcast_to(np.linspace(.1,.7,7)[:,None,None,None],(7,2,10,3)).astype(np.float32)
        out=correct_site({"rise":v},{"rise":np.zeros((7,2,3),np.float32)})["rise"]
        np.testing.assert_allclose(out,v,atol=1e-6)
        self.assertTrue((np.diff(out,axis=0)>=-1e-7).all())

class ApiTest(unittest.TestCase):
    def setUp(self):
        self.when=datetime(2026,12,24,2,tzinfo=timezone.utc)
        self.fixture={"success":True,"count":1,"stations":[{"id":123,"name":"Example station (synthetic)","brand":"Example",
            "state":"QLD","lat":-27.5,"lng":153.0,"fuels":[{"type":"ULP","price":169.9,"updated":"2026-12-24T11:30:00"},
                    {"type":"E10","price":0,"updated":"2026-12-24T11:30:00"}]}]}
    def test_permission(self):
        with self.assertRaises(PermissionError):normalize_area(self.fixture,fetched_at=self.when)
    def test_timezone_and_id(self):
        v=normalize_area(self.fixture,fetched_at=self.when,written_authorization=True)
        self.assertEqual(len(v),1);self.assertEqual(v[0]["grade"],"U91")
        self.assertEqual(v[0]["price_cpl"],169.9);self.assertIsNone(v[0]["official_station_id"])
        self.assertEqual(v[0]["timestamp_status"],"timezone_unverified");self.assertFalse(v[0]["forecast_ready"])
        v=normalize_area(self.fixture,fetched_at=self.when,written_authorization=True,
                         verified_source_timezone="Australia/Brisbane",official_id_map={"123":"61401545"})
        self.assertEqual(v[0]["official_station_id"],"61401545")
        self.assertEqual(v[0]["quote_age_seconds"],1800)
        self.assertTrue(v[0]["eligible_for_research_crosscheck"]);self.assertFalse(v[0]["forecast_ready"])
if __name__=="__main__":unittest.main()
