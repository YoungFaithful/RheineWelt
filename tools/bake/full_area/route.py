"""Shortest drivable way over the streets of baked worlds, one-way respected, closures cut. route.py WORLD x,z x,z [x,z ...]"""
import sys,json,glob,math,heapq
from collections import defaultdict
W=sys.argv[1]; pts=[tuple(map(float,a.split(","))) for a in sys.argv[2:]]
CAR=("motorway","trunk","primary","secondary","tertiary","residential","unclassified","living_street")
R=[r for f in glob.glob(W+"/tiles/*/data.json") for r in json.load(open(f))["roads"] if r["class"].startswith(CAR) and len(r["line"])>=4]
runs=defaultdict(list)
for f in glob.glob(W+"/barriers/*_*.json"):
    for r in json.load(open(f))["runs"]:
        if str(r.get("why","")).startswith("closed"):
            l=r["line"]
            for i in range(0,len(l)-3,2): runs[(int(l[i]//50),int(l[i+1]//50))].append((l[i:i+4],r["why"]))
C=json.load(open(sys.path[0]+"/closed.json"))["lines"]; on=defaultdict(set)
for c in C: on[c["why"]].add(c.get("on"))
def cross(a,b,c,d):
    o=lambda p,q,r:(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
    return o(a,b,c)*o(a,b,d)<0 and o(c,d,a)*o(c,d,b)<0
key=lambda p:(round(p[0]*2),round(p[1]*2))
G=defaultdict(list); shut=0; info={}
ends=defaultdict(list)
for r in R:
    p=list(zip(r["line"][::2],r["line"][1::2]))
    for a,b in zip(p,p[1:]):
        n=max(1,int(math.dist(a,b)//10)); q=[(a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n) for i in range(n+1)]
        for u,v in zip(q,q[1:]):
            hit=False
            for i in range(-1,2):
                for j in range(-1,2):
                    for l,why in runs.get((int(u[0]//50)+i,int(u[1]//50)+j),()):
                        if cross(u,v,l[:2],l[2:]) and (r["id"] in on[why] or not (r.get("bridge") or r.get("tunnel"))): hit=True
            if hit: shut+=1; continue
            d=math.dist(u,v); ow=str(r.get("oneway") or "")
            A,B=key(u),key(v)
            if ow not in ("-1",): G[A].append((B,d,r))
            if ow in ("-1","","False","no","0","None"): G[B].append((A,d,r))
            info[A]=u; info[B]=v
K=list(info); grid=defaultdict(list)
for k in K: grid[(k[0]//2,k[1]//2)].append(k)
for k in K:
    for i in range(-1,2):
        for j in range(-1,2):
            for q in grid[(k[0]//2+i,k[1]//2+j)]:
                if q!=k and math.dist(info[k],info[q])<.5: G[k].append((q,0,None))
print(len(R),"streets",shut,"pieces shut; oneway values",{str(r.get("oneway")) for r in R})
total=0
for s,t in zip(pts,pts[1:]):
    S,T=(min(K,key=lambda k:math.dist(info[k],p)) for p in (s,t)); D={S:0}; prev={}; h=[(0,S)]
    while h:
        d,u=heapq.heappop(h)
        if u==T: break
        if d>D[u]: continue
        for v,w,r in G[u]:
            if d+w<D.get(v,1e9): D[v]=d+w; prev[v]=(u,r); heapq.heappush(h,(d+w,v))
    if T not in D: print(s,"->",t,"NO WAY; snapped",info[S],info[T],"reached",len(D)); continue
    names=[]; u=T; tiles=[]
    while u!=S:
        q=f"{int(info[u][0]//500)}_{int(info[u][1]//500)}"
        if not tiles or tiles[-1]!=q: tiles.append(q)
        u,r=prev[u]
        if r:
            n=r.get("name") or r.get("ref") or r["class"]
            if not names or names[-1]!=n: names.append(n)
    print(s,"->",t,f"{D[T]:.0f} m, start/end off by {math.dist(info[S],s):.0f}/{math.dist(info[T],t):.0f} m\n   "," > ".join(names[::-1])[:900],"\n    tiles"," ".join(tiles[::-1])); total+=D[T]
print("total",round(total))
