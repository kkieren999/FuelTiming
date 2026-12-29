"""Frozen Phase 6 inference on the new synthetic stress panel; no fitting."""
import base64, gzip, importlib.util, json, struct, sys
from pathlib import Path
import numpy as np
root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("demo",root/"scripts/build-phase6-demo.py")
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
p=json.load(sys.stdin)
lock=json.loads(m.LOCK.read_text())
assert m.sha(m.MODEL)==lock["code_sha256"]["phase6/results/short-shadow.json.gz"]
p4lock=json.loads((m.RESEARCH/"phase4/results/regime-freeze.json").read_text())
assert m.sha(m.PHASE4_MODEL)==p4lock["code_sha256"]["phase4/results/regime-shadow.json"]
calendar=dict(p,start=79)
n=p["last"]-p["first"]+1
d=m.make_data(calendar,n); x,c,s=m.components(d)
begin=p["start"]-p["first"]
cost,events,buy=m.score(d,x,c,s,d.dates[begin],d.dates[-1])
# Independent truncated prefix at first stress close.
prefix=m.make_data(calendar,begin+1); px,pc,ps=m.components(prefix)
a,b,bb=m.score(prefix,px,pc,ps,prefix.dates[-1],prefix.dates[-1])
np.testing.assert_allclose(a[:,:,0],cost[:,:,0],rtol=0,atol=0,equal_nan=True)
for k in events: np.testing.assert_allclose(b[k][:,:,0],events[k][:,:,0],rtol=0,atol=0,equal_nan=True)
np.testing.assert_equal(bb[:,:,0],buy[:,:,0])
replays={}
for g,grade in enumerate(p["grades"]):
 rows={}
 for si,site in enumerate(p["sites"]):
  if grade not in site["fuels"]: continue
  binary=bytearray()
  for j in range(p["length"]):
   i=begin+j; price=p["prices"][g][i][si]
   comp=d.X[g,i,si,list(d.names).index("comparable_4")]
   if price is None or not np.isfinite(comp) or comp<20:
    binary.extend(bytes(64)); continue
   cs=cost[:,g,j,si]; rise=events["rise"][:,g,j,si]; save=events["save"][:,g,j,si]
   assert all(np.isfinite(v).all() for v in (cs,rise,save))
   assert (np.diff(rise)>=0).all() and (np.diff(save)>=0).all()
   mask=sum(1<<h for h,v in enumerate(buy[:,g,j,si]) if v)
   binary.extend(struct.pack("<HBB15f",price,int(c["primary"][g,i,si]),mask,*cs,*rise,*save))
  rows[site["id"]]=base64.b64encode(binary).decode()
 replays[grade]={"model":"phase6-short-frozen-2026-11-30","grade":grade,"firstDay":p["start"],"length":p["length"],"rows":rows}
out={**p,"replays":replays,"causalPrefix":True,"modelSha256":m.sha(m.MODEL)}
Path(sys.argv[1]).write_bytes(gzip.compress(json.dumps(out,separators=(",",":"),allow_nan=False).encode(),mtime=0))
print("Stress replay saved; frozen hashes and causal prefix parity passed",file=sys.stderr)
