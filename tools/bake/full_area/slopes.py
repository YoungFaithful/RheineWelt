# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy"]
# ///
"""Car roads on the ground that hang on a slope a car falls down: the ground 1 m left, right, ahead and behind of the middle line.

Decks and lids (roads/*/collision.bin, tiles/*/buildings_col.bin) count as ground; the ends of bridges and tunnels are left out
(8 m). The list has the form of ride.json, so close_faults.py --ride LIST --service --add OUT.json proposes the barriers.

  uv run tools/bake/full_area/slopes.py --world DIR --out slope.json [--limit 0.45]
"""
import argparse, json, math
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--limit", type=float, default=0.45)
a_ = ap.parse_args()
W, OUT, LIM = a_.world, a_.out, a_.limit
HEIGHT = lru_cache(None)(lambda t: np.fromfile(W / f"tiles/{t}/height.bin", "<f4").reshape(251, 251))


def ground(x, z):
    h = HEIGHT(f"{int(x // 500)}_{int(z // 500)}")
    fx, fz = (x % 500) / 2, (z % 500) / 2
    i, j = int(fz), int(fx)
    u, v = fx - j, fz - i
    return float(h[i, j] * (1 - u) * (1 - v) + h[i, j + 1] * u * (1 - v) + h[i + 1, j] * (1 - u) * v + h[i + 1, j + 1] * u * v)


CAR=("service","motorway","trunk","primary","secondary","tertiary","residential","unclassified","living_street")
R=[]; B=[]
def walk(l,s):
    p=np.reshape(l,(-1,2))
    for a,b in zip(p,p[1:]):
        L=math.dist(a,b)
        if L<.05: continue
        d=(b-a)/L
        for t in np.arange(min(s/2,L/2),L,s): yield a+d*t,d
have={f.parent.name for f in W.glob("tiles/*/height.bin")}
for f in sorted(W.glob("tiles/*/data.json")):
    for r in json.load(open(f))["roads"]:
        if not r["class"].startswith(CAR): continue
        if r.get("bridge") or r.get("tunnel"): B+=[c for c,_ in walk(r["line"],2)]
        else: R.append((f.parent.name,r))
K=cKDTree(np.array(B)); F=defaultdict(list)
def solid(p):
    if not p.exists(): return np.zeros((0,3,3))
    b=p.read_bytes(); nv,ni=np.frombuffer(b,"<u4",2); v=np.frombuffer(b,"<f4",nv*3,8).reshape(-1,3).astype(float); return v[np.frombuffer(b,"<u4",ni*3,8+nv*12)].reshape(-1,3,3)
from functools import lru_cache
@lru_cache(None)
def grid(t):
    T=np.concatenate([solid(W/f"roads/{t}/collision.bin"),solid(W/f"tiles/{t}/buildings_col.bin")]); G=defaultdict(list)
    n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); T=T[np.abs(n[:,1])>.5*np.linalg.norm(n,axis=1)+1e-9] if len(T) else T
    for i,(l,h) in enumerate(zip(T.min(1),T.max(1))):
        for x in range(int(l[0]//4),int(h[0]//4)+1):
            for z in range(int(l[2]//4),int(h[2]//4)+1): G[x,z].append(i)
    return T,G
def g(p):
    x,z=map(float,p); t=f"{int(x//500)}_{int(z//500)}"
    if t not in have: return None
    o=[ground(x,z)]; T,G=grid(t)
    for i in G.get((int(x//4),int(z//4)),()):
        A,B_,C=T[i]; q=(B_[0]-A[0])*(C[2]-A[2])-(C[0]-A[0])*(B_[2]-A[2])
        if abs(q)<1e-9: continue
        u=((x-A[0])*(C[2]-A[2])-(C[0]-A[0])*(z-A[2]))/q; v=((B_[0]-A[0])*(z-A[2])-(x-A[0])*(B_[2]-A[2]))/q
        if u>-.01 and v>-.01 and u+v<1.01: o.append(A[1]+u*(B_[1]-A[1])+v*(C[1]-A[1]))
    return o
dif=lambda a,b:min(abs(p-q) for p in a for q in b)/2
for t,r in R:
    for c,d in walk(r["line"],1.5):
        n=np.array([-d[1],d[0]]); q=[ground(*p) if f"{int(p[0]//500)}_{int(p[1]//500)}" in have else 0 for p in(c+n,c-n,c+d,c-d)]
        if max(abs(q[0]-q[1]),abs(q[2]-q[3]))/2<LIM: continue
        h=[g(q) for q in(c+n,c-n,c+d,c-d)]
        if None in h: continue
        ac,al=dif(h[0],h[1]),dif(h[2],h[3])
        if max(ac,al)>LIM and K.query(c)[0]>8: F[r["id"]].append((r,round(float(c[0]),1),round(float(c[1]),1),round(ac,2),round(al,2),t))
print("ways",len(F),Counter(v[0][0]["class"] for v in F.values()))
m=lambda v:max(max(a[3:5]) for a in v)
for w,v in sorted(F.items(),key=lambda q:(q[1][0][0]["class"]=="service",-m(q[1]))):
    b=max(v,key=lambda a:max(a[3:5]))
    if b[0]["class"]!="service" : print("  ",w,b[0]["class"],b[0].get("name"),b[1:],len(v))
json.dump([dict(way=w,kind="slope",worst=f"{m(v)*100:.0f} %",name=v[0][0].get("name") or "",at=v[0][1:3],all=[a[1:3] for a in v],**{"class":v[0][0]["class"]}) for w,v in F.items()],open(OUT,"w"))
