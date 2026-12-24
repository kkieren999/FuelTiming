"""Mechanical unit tests and point-in-time leakage checks (not performance tests)."""
from pathlib import Path
from types import SimpleNamespace
import unittest
import numpy as np
from adaptive import past_sum,correction,expert_actions,extra_features,H
class TestAdaptive(unittest.TestCase):
    def test_maturity(self):
        a=np.ones((1,20,1));v=past_sum(a,3)
        np.testing.assert_equal(v[0,:8,0],0)
        np.testing.assert_equal(v[0,8:12,0],[1,2,3,3])
        a[0,6,0]=99;w=past_sum(a,3)
        np.testing.assert_equal(w[:,:14],v[:,:14])
        self.assertGreater(w[0,14,0],v[0,14,0])
    def test_probability_drift_no_lookahead(self):
        shape=(2,80,40);y=np.zeros(shape);p=np.full(shape,.4,np.float32)
        valid=np.ones(shape,bool);context=np.zeros(shape,np.int8)
        a=correction(y,p,valid,context,42,.75)
        np.testing.assert_allclose(a[:,:8],p[:,:8],atol=1e-6)
        self.assertLess(a[0,50,0],p[0,50,0])
        y[:,40:]=1;valid[:,50:]=False
        b=correction(y,p,valid,context,42,.75)
        np.testing.assert_array_equal(a[:,:48],b[:,:48])
        self.assertTrue(np.isfinite(b).all())
        self.assertTrue(((b>=0)&(b<=1)).all())
        p[0,0,0]=np.nan
        self.assertTrue(np.isnan(correction(y,p,valid,context,42,.75)[0,0,0]))
    def test_expert_selection_strict_delay(self):
        shape=(2,80,40);p=np.full(shape,170,np.float32);z=SimpleNamespace(p=p,complete=np.ones(shape,bool))
        base=np.full(shape,175,np.float32);better=np.full(shape,165,np.float32);delay=np.zeros(shape,np.int8)
        cfg={"window":42,"margin_c":.15,"station":True};context=np.zeros(shape,np.int8)
        experts={"phase2":{h:(base,delay) for h in H},"better":{h:(better,delay) for h in H}}
        actions,_,hist=expert_actions(z,experts,context,cfg)
        self.assertTrue((hist[7][:,:8]==0).all())
        self.assertTrue((hist[7][:,60]==1).all())
        better[:,35:]=500
        _,_,hist2=expert_actions(z,experts,context,cfg)
        np.testing.assert_equal(hist[7][:,:43],hist2[7][:,:43])
        self.assertTrue((hist2[7][:,75]==0).all())
    def test_extra_feature_prefix(self):
        rng=np.random.default_rng(71)
        p=(160+rng.normal(size=(2,160,12)).cumsum(axis=1)*1.7).astype(np.float32)
        p[:,20:24,0]=np.nan
        a=extra_features(SimpleNamespace(p=p))
        b=extra_features(SimpleNamespace(p=p[:,:100]))
        np.testing.assert_allclose(a[:,:100],b,atol=1e-6,rtol=1e-6,equal_nan=True)
        # Even a massive future price shock cannot modify earlier features.
        p[:,100:]+=100
        c=extra_features(SimpleNamespace(p=p))
        np.testing.assert_allclose(a[:,:100],c[:,:100],atol=1e-6,rtol=1e-6,equal_nan=True)
if __name__=="__main__":unittest.main()
