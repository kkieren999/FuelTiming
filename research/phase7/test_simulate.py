import unittest
import numpy as np
from simulate import cadence,limits,opportunities,PROTOCOL,POLICIES,metrics
class SimulationTests(unittest.TestCase):
    def test_future_stamps_do_not_enter_cadence(self):
        prior=[0,7,14,21,28,35]
        self.assertEqual(cadence(prior,40),cadence(prior+[41,50,60],40))
        self.assertEqual(cadence(prior,40)["median"],2)
        self.assertIsNone(cadence(prior[:4],20))
    def test_all_rules_respect_confirmed_limit_and_variable_history_fallback(self):
        for policy in POLICIES:
            for safe in range(6):
                for c in [None,{"early":-2.5,"median":-.5,"late":1.5,"regular":True},{"early":1.9,"median":3.4,"late":4.5,"regular":True},{"early":-1,"median":1,"late":8,"regular":False}]:
                    horizon,threshold=limits(policy,safe,c)
                    self.assertTrue(0<=horizon<=safe)
                    if policy.startswith("personal_") and (c is None or not c["regular"]):
                        self.assertEqual((horizon,threshold),(safe,1.))
    def test_paired_generated_opportunities_and_cold_start(self):
        # Known, daily complete, flat fake prices. Only logging changes.
        n=25;p=np.full((2,n,1),170.,np.float32)
        a={"price":p,"stable":np.ones((2,1),bool),"known":np.ones((2,1),bool),
           "sites":np.array(["test"]),"all_scope":np.ones_like(p,bool),"scope":np.ones_like(p,bool),
           "value":np.zeros((5,2,n,1)),"teacher_days":np.zeros((6,2,n,1),np.int8),
           "teacher_paid":np.full((6,2,n,1),170.)}
        original=PROTOCOL["users_per_grade_profile_per_fold"]
        try:
            PROTOCOL["users_per_grade_profile_per_fold"]=2
            r,c=opportunities(a,"development")
            cold,cc=opportunities(a,"development",cold=True)
            self.assertGreater(len(r),0);self.assertEqual(len(r),len(cold))
            for x,y in zip(r,cold):
                self.assertEqual((x["user"],x["s"],x["t"],x["h"],x["paid"]["phase6"]),(y["user"],y["s"],y["t"],y["h"],y["paid"]["phase6"]))
                self.assertTrue(all(0<=d<=x["h"] for d in x["delay"].values()))
            self.assertEqual(metrics(r,"phase6")["unsafe_wait"],0)
            self.assertEqual(metrics(r,"phase6")["regret"],0)
        finally:PROTOCOL["users_per_grade_profile_per_fold"]=original
if __name__=="__main__":unittest.main()
