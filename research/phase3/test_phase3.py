"""Synthetic unit tests for mechanics, not predictive accuracy evidence."""
import json, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace
import numpy as np
import pandas as pd
from challenger import act, gains
from frozen import array_hash, schedule_prefix, load_lock, require
from ingest import months

class TestPhase3(unittest.TestCase):
    def test_wait_limit_and_no_future_quote_used(self):
        p=np.array([[[170.],[165.],[210.],[160.]]],np.float32)
        d=SimpleNamespace(p=p)
        a=np.full((7,)+p.shape,3.,np.float32)
        risk=np.zeros_like(p)
        paid,delay=act(d,a,risk,1,(0,120))
        self.assertEqual(paid[0,0,0],165)
        self.assertEqual(delay[0,0,0],1)
        risk[0,0,0]=.1
        paid,delay=act(d,a,risk,1,(0,120))
        self.assertEqual(paid[0,0,0],170)
        self.assertEqual(delay[0,0,0],0)
        changed=SimpleNamespace(p=p.copy());changed.p[0,1:,0]=99
        paid2,delay2=act(changed,a,risk,1,(0,120))
        self.assertEqual(paid2[0,0,0],paid[0,0,0])
        self.assertEqual(delay2[0,0,0],delay[0,0,0])
        # Missing forecasts cannot cause waiting.
        a[0,0,0,0]=np.nan
        paid,delay=act(d,a,risk,1,(0,120))
        self.assertEqual(delay[0,0,0],0)
    def test_gain_horizons(self):
        d=SimpleNamespace(p=np.array([[[170.],[180.],[160.],[165.],[154.],[153.],[153.],[152.]]]))
        a=gains(d)
        np.testing.assert_allclose(a[:,0,0,0],[0,10,10,16,17,17,18])
        self.assertTrue(np.isnan(a[6,0,1,0]))
    def test_array_integrity(self):
        a=np.array([1.,np.nan,-0.])
        self.assertEqual(array_hash(a),array_hash(np.array([1.,np.nan,0.],dtype=np.float32)))
        self.assertNotEqual(array_hash(a),array_hash(np.array([2.,np.nan,0.])))
        with self.assertRaises(ValueError):require(False,"test")
    def test_dates(self):
        self.assertEqual(list(map(str,months("2027-01","2027-02-01"))),["2026-12","2027-01"])
        for end,now in [("2026-12","2026-12-24"),("2027-01","2027-01-31"),("2026-11","2027-01-01")]:
            with self.assertRaises(ValueError):months(end,now)
    def test_schedule_prefix(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"s.json"
            rows=[{"grade":"E10","site":"1","day":0,"tier":"Fill up"}]
            p.write_text(json.dumps({"rows":rows}));a=schedule_prefix(p,1)
            rows.append({"grade":"U91","site":"2","day":1,"tier":"Watch"})
            p.write_text(json.dumps({"rows":rows}));self.assertEqual(a,schedule_prefix(p,1))
            rows[0]["tier"]="Watch";p.write_text(json.dumps({"rows":rows}))
            self.assertNotEqual(a,schedule_prefix(p,1))
    def test_frozen_lock(self):
        lock=load_lock()
        self.assertEqual(len(lock["cohort"]),230)
        self.assertGreater(pd.Timestamp(lock["strict_prospective_start"]),pd.Timestamp(lock["freeze_date_aest"]))

if __name__=="__main__":unittest.main()
