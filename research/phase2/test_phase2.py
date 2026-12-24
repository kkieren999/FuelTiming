import unittest
import numpy as np
import pandas as pd
from features import build_features,labels,cycle_clock,forward
from train import Data,purchase,policy_metric,model,logit
from adaptive_alert import pick,adaptive
from export_model import export,predict_portable,recommendation
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
class TestPhase2(unittest.TestCase):
    def test_labels_match_manual_and_require_complete_window(self):
        p=np.array([130,128,125,150,151,145,144,143,np.nan,120],np.float32)[:,None]
        r,s,ok,lead=labels(p)
        self.assertTrue(ok[0,0]);self.assertFalse(ok[1,0])
        self.assertTrue(s[1,0,0]);self.assertFalse(r[1,0,0])
        self.assertTrue(r[2,0,0]);self.assertEqual(lead[0,0],3)
        self.assertFalse(r[:,1,0].any())
    def test_features_prefix_invariance(self):
        rng=np.random.default_rng(20)
        p=(130+np.cumsum(rng.choice([-2,0,1,10],size=(90,4)),axis=0)).astype(np.float32)
        other=p+2;age=np.zeros_like(p);dates=pd.date_range("2024-01-01",periods=90)
        order=np.array([[1,2,3],[0,2,3],[0,3,1],[0,1,2]])
        evt={k:np.zeros_like(p) for k in ("up","down","late","report","hour")}
        a,n,g=build_features(p,other,age,dates,order,evt,"E10")
        p[60:]=500;other[60:]=20;evt["up"][60:]=1
        b,_,_=build_features(p,other,age,dates,order,evt,"E10")
        np.testing.assert_allclose(a[:60],b[:60],equal_nan=True)
        self.assertEqual(len(n),61)
        self.assertEqual(len(g),61)
    def test_cycle_clock_waits_for_a_reset(self):
        b=np.zeros(40);b[[1,2,20]]=.2
        age,quiet,gap=cycle_clock(b,np.full(40,30),np.full(40,6))
        self.assertTrue(np.isnan(age[0]));self.assertEqual(age[19],18);self.assertEqual(age[20],0)
        self.assertEqual(gap[20],19)
    def test_split_purges_last_seven_days(self):
        d=Data.__new__(Data);d.dates=pd.date_range("2024-01-01",periods=20)
        d.complete=np.ones((2,20,1),bool)
        m=d.scope("2024-01-01","2024-01-15")
        self.assertEqual(m.sum(),16);self.assertTrue(m[0,7,0]);self.assertFalse(m[0,8,0])
    def test_policy_uses_remaining_wait_not_original_horizon(self):
        d=Data.__new__(Data);d.p=np.array([[[140],[125],[200],[200],[200],[200],[200],[200]]]*2,dtype=np.float32)
        d.shape=d.p.shape;d.schedule=np.zeros(d.shape,np.int8)
        r=np.zeros((7,)+d.shape,np.float32);s=np.ones_like(r)
        # On day 1 the six-day score says buy, but seven-day score says wait.
        r[5,:,1,0]=.9;s[5,:,1,0]=.1
        paid,delay=purchase(d,{"rise":r,"save":s},7,[0,1,3])
        self.assertTrue(np.all(delay[:,0,0]==1));self.assertTrue(np.all(paid[:,0,0]==125))
        mask=np.zeros(d.shape,bool);mask[:,0,0]=True
        self.assertAlmostEqual(policy_metric(d,paid,delay,mask,7)["E10"]["regret"],0)
    def test_rank_threshold_retention_and_ties(self):
        scores=np.arange(120,dtype=float)/120;y=np.zeros(120,bool);y[20:]=True
        result=pick(scores,y,np.zeros(120),.975)
        _,w,t=result;sel=(1-w)*scores>=t-1e-7
        self.assertGreaterEqual((y&sel).sum(),98)
    def test_adaptive_never_uses_unmatured_outcomes(self):
        d=Data.__new__(Data);d.dates=pd.date_range("2024-01-01",periods=220);d.shape=(2,220,2)
        d.schedule=np.ones(d.shape,np.int8);d.complete=np.ones(d.shape,bool)
        d.lead=np.where(np.arange(220)[None,:,None]%4==0,0,3)*np.ones(d.shape,np.int8)
        rng=np.random.default_rng(21);score=rng.random(d.shape)
        a,_=adaptive(d,score,str(d.dates[150].date()),str(d.dates[180].date()),120)
        # At day 165 all labels dated after 158 are immature. Flipping them
        # must not alter any decision through 165.
        d.lead[:,159:]=np.where(d.lead[:,159:]>0,0,3)
        b,_=adaptive(d,score,str(d.dates[150].date()),str(d.dates[180].date()),120)
        np.testing.assert_equal(a[:,:166],b[:,:166])
    def test_portable_predictor_equivalence_and_zero_wait(self):
        rng=np.random.default_rng(44);x=rng.normal(size=(150,3)).astype(np.float32);x[::6,1]=np.nan
        h=rng.integers(1,8,len(x));z=np.column_stack([x,h]);y=(x[:,0]+.1*h>0).astype(int)
        with threadpool_limits(limits=1):
            m=model("logistic");m.fit(z,y);cs=[]
            for k in range(1,8):
                zz=np.column_stack([x,np.full(len(x),k)]);raw=m.predict_proba(zz)[:,1]
                c=LogisticRegression().fit(logit(raw),y);cs.append(c)
            art=export({"rise":(m,cs),"save":(m,cs)},["price","comparable_4","third"],[0,1,3],{},"test")
            out=predict_portable(art,x)
            expected=np.maximum.accumulate(np.stack([c.predict_proba(logit(m.predict_proba(np.column_stack([x,np.full(len(x),i)]))[:,1]))[:,1] for i,c in enumerate(cs,1)]),axis=0)
            np.testing.assert_allclose(out["rise"],expected,rtol=1e-6,atol=1e-6)
            self.assertEqual(recommendation(art,[np.nan,np.nan,0],0)["action"],"Fill up")
            self.assertEqual(recommendation(art,[np.nan,50,0],3)["action"],"Insufficient data")
            self.assertEqual(recommendation(art,[140,np.nan,0],3)["action"],"Insufficient data")
if __name__=="__main__":unittest.main()
