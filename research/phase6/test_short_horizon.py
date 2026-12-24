"""Synthetic mechanics checks; no predictive accuracy claim."""
from types import SimpleNamespace
import unittest
import numpy as np
from short_horizon import wait_decision,score_prob,H
from direct_cost import wait_outcome
class TestShortHorizon(unittest.TestCase):
    def setUp(self):
        self.z=SimpleNamespace(p=np.array([[[170.],[160.],[190.],[155.],[165.],[180.],[150.]]],np.float32))
        self.z.shape=self.z.p.shape
        self.cheap=np.ones(self.z.shape,bool)
        # Teacher buys at its deadline in this synthetic panel.
        self.teacher={}
        for h in range(6):
            paid=np.full_like(self.z.p,np.nan);delay=np.full(self.z.shape,-1,np.int8)
            if h==0:paid=self.z.p.copy();delay[:]=0
            else:paid[:,:-h]=self.z.p[:,h:];delay[:,:-h]=h
            self.teacher[h]=(paid,delay)
        self.val=np.zeros((5,)+self.z.shape,np.float32)
    def test_wait_action_matches_teacher_and_deadline(self):
        a=wait_decision(self.z,self.teacher,self.val,self.cheap,0.)
        for h in H:
            self.assertEqual(a[h][0][0,0,0],self.z.p[0,h,0])
            self.assertEqual(a[h][1][0,0,0],h)
    def test_costly_wait_risk_cap(self):
        risk=np.zeros_like(self.val);risk[:,0,0,0]=.2
        out=wait_decision(self.z,self.teacher,self.val,self.cheap,0.,risk,.1)
        for h in H:self.assertEqual(out[h][1][0,0,0],0)
    def test_missing_forecast_and_noncheap_fallback(self):
        self.val[:,0,0,0]=np.nan
        a=wait_decision(self.z,self.teacher,self.val,self.cheap,0.)
        self.assertEqual(a[1][0][0,0,0],170)
        self.cheap[0,0,0]=False
        a=wait_decision(self.z,self.teacher,self.val,self.cheap,0.)
        self.assertEqual(a[1][0][0,0,0],160)
    def test_decision_cannot_observe_future_label(self):
        risk=np.zeros_like(self.val);risk[:,0,0,0]=.2
        a=wait_decision(self.z,self.teacher,self.val,self.cheap,0.,risk,.1)
        self.z.p[0,1:]=1
        for h in H:self.teacher[h][0][0,0,0]=1
        b=wait_decision(self.z,self.teacher,self.val,self.cheap,0.,risk,.1)
        for h in H:self.assertEqual(a[h][0][0,0,0],b[h][0][0,0,0])
    def test_rare_hike_ranking_not_precision_identity(self):
        y=np.zeros(100,bool);y[0]=True;y[1]=True
        p=np.linspace(1,0,100)
        m=score_prob(y,p)
        self.assertAlmostEqual(m["ap"],1);self.assertAlmostEqual(m["top5_precision"],.4)
        self.assertAlmostEqual(m["top5_recall"],1)
        self.assertAlmostEqual(m["base_rate"],.02)
if __name__=="__main__":unittest.main()
