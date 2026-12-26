# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2"]
# ///
"""Checks a baked stretch from its files: steps along every lane, headroom, grades, ends of slip roads. Writes check.json.

    uv run tools/bake/motorway/check.py <stretch folder> <joined world>
"""
import pickle,json,struct,sys,numpy as np
from collections import defaultdict
P=sys.argv[1]; W=sys.argv[2]
D=pickle.load(open(P+"/chains.pkl","rb")); C=D["chains"]
tri=[]
for t in D["tiles"]:
    try: b=open(f"{P}/tiles/{t}/buildings_col.bin","rb").read()
    except FileNotFoundError: continue
    nv,nt=struct.unpack("<II",b[:8]); v=np.frombuffer(b,"<f4",nv*3,8).reshape(-1,3); i=np.frombuffer(b,"<u4",nt*3,8+nv*12).reshape(-1,3); tri.append(v[i].astype(float))
tri=np.concatenate(tri); print(len(tri),"solid triangles")
import os
ids={t["id"] for t in json.load(open(W+"/manifest.json"))["tiles"]}
H={}
def hb(t):
    if t not in H:
        f=f"{P}/tiles/{t}/height.bin"; f=f if os.path.exists(f) else f"{W}/tiles/{t}/height.bin"
        H[t]=np.fromfile(f,"<f4").reshape(251,251) if os.path.exists(f) else None
    return H[t]
def ground(x,z):
    t=f"{int(x//500)}_{int(z//500)}"; h=hb(t)
    if h is None: return np.nan
    q=(x%500)/2,(z%500)/2; i,j=min(249,int(q[0])),min(249,int(q[1])); a,b=q[0]-i,q[1]-j
    return h[j,i]+(h[j,i+1]-h[j,i])*a+(h[j+1,i]-h[j,i])*b if a+b<=1 else h[j+1,i+1]+(h[j+1,i]-h[j+1,i+1])*(1-a)+(h[j,i+1]-h[j+1,i+1])*(1-b)
cell=defaultdict(list); lo=tri.min(1); hi=tri.max(1)
for k in range(len(tri)):
    for a in range(int(lo[k,0]//10),int(hi[k,0]//10)+1):
        for b in range(int(lo[k,2]//10),int(hi[k,2]//10)+1): cell[a,b].append(k)
cell={k:np.array(v) for k,v in cell.items()}
def floors(x,z):
    ks=cell.get((int(x//10),int(z//10)))
    out=[ground(x,z)]
    if ks is not None:
        t=tri[ks]; e1=t[:,1]-t[:,0]; e2=t[:,2]-t[:,0]; ar=e1[:,0]*e2[:,2]-e1[:,2]*e2[:,0]; ok=np.abs(ar)>1e-4
        t,e1,e2,ar=t[ok],e1[ok],e2[ok],ar[ok]; dx,dz=x-t[:,0,0],z-t[:,0,2]
        u=(dx*e2[:,2]-dz*e2[:,0])/ar; v=(dz*e1[:,0]-dx*e1[:,2])/ar; m=(u>=-1e-6)&(v>=-1e-6)&(u+v<=1+1e-6)
        out+=list((t[:,0,1]+u*e1[:,1]+v*e2[:,1])[m])
    return np.sort([o for o in out if not np.isnan(o)])
steep=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]); steep=np.abs(steep[:,1])<.5*np.maximum(np.linalg.norm(steep,axis=1),1e-9)
cs={k:v[steep[v]] for k,v in cell.items() if steep[v].any()}
def wall(a,b):
    """True where something solid and upright stands across the way from a to b (x, y, z)."""
    ks=[cs[k] for k in {(int(q[0]//10),int(q[2]//10)) for q in (a,b)} if k in cs]
    if not ks: return False
    t=tri[np.unique(np.concatenate(ks))]; d=b-a; e1=t[:,1]-t[:,0]; e2=t[:,2]-t[:,0]; p=np.cross(d,e2); det=(e1*p).sum(1); ok=np.abs(det)>1e-9
    t,e1,e2,p,det=t[ok],e1[ok],e2[ok],p[ok],det[ok]; r=a-t[:,0]; u=(r*p).sum(1)/det; q=np.cross(r,e1); v=(q@d)/det; w=(e2*q).sum(1)/det
    return bool(((u>=0)&(v>=0)&(u+v<=1)&(w>=0)&(w<=1)).any())
walls=[]
bad=[];room=[];gr=0;nn=0;by=defaultdict(float);IN=set(D["tiles"])
inn=lambda q: np.array([f"{int(x//500)}_{int(z//500)}" in IN for x,z in q])
for c in C:
    if c["kind"] not in("main","link","road"): continue
    s=np.arange(.6,c["s"][-1]-.5,1.0)  # the first and last half metre lie on another road's paving, whose lanes are driven too
    p=np.stack([np.interp(s,c["s"],c["p"][:,a]) for a in(0,1)],1); n=np.stack([np.interp(s,c["s"],c["n"][:,a]) for a in(0,1)],1); h=np.interp(s,c["s"],c["h"])
    L=c["lanes"].max(); by[c["kind"]]+=inn(p).sum()/1000
    for lane in range(L):
        off=np.interp(s,c["s"],-c["la"]+(np.minimum(lane,c["lanes"]-1)+.5)*c["lw"])
        q=p+n*off[:,None]; y=None; here=inn(q)
        if c["kind"]!="road":
            for up in (1.0,2.5):
                e=np.stack([q[:,0],h+up,q[:,1]],1)
                walls+=[(up,next((w[0] for w in c["ways"] if s[k]<=c["raw_s"][w[2]]+.01),0),lane,round(q[k][0]),round(q[k][1])) for k in range(len(q)-1) if here[k] and here[k+1] and wall(e[k],e[k+1])]
        for k,(x,z) in enumerate(q):
            if not here[k]: y=None; continue
            f=floors(x,z); nn+=1
            if y is None: g=f[f<=f[np.argmin(np.abs(f-h[k]))]+.6][-1]  # the top one: beside an old square the ground lies hidden under paving that rises to it
            else:
                r=f[f<=y+.6]; g=r[-1] if len(r) else f[0]
                if k and abs(g-y)>.045+abs(h[k]-h[k-1]): bad.append((round(g-y,3),c["kind"],next((w[0] for w in c["ways"] if s[k]<=c["raw_s"][w[2]]+.01),0),lane,round(x,1),round(z,1)))
            up=f[f>g+1.2]
            if len(up) and not c["tunnel"][min(len(c["s"])-1,int(round(s[k]/c["s"][1])))]: room.append((round(up[0]-g,2),c["kind"],round(x),round(z)))
            y=g
    for off in ((-c["wl"]+.4,c["wr"]-.4) if c["kind"]!="road" else ()):  # headroom over the edges of the paving too
        q=p+n*np.interp(s,c["s"],off)[:,None]; here=inn(q)
        for k in range(0,len(q),2):
            if not here[k] or c["tunnel"][min(len(c["s"])-1,int(round(s[k]/c["s"][1])))]: continue
            f=floors(*q[k]); up=f[(f>h[k]+1.2)&(f<h[k]+12)]
            if len(up): room.append((round(up[0]-h[k],2),c["kind"],round(q[k][0]),round(q[k][1])))
    gr=max(gr,np.abs(np.gradient(c["h"],c["s"])).max()) if c["kind"]!="road" else gr
ends=defaultdict(list)
for c in C:
    if c["kind"] in("main","link","road"):
        for k,v in enumerate(c["nodes"]):
            if v is not None: ends[v].append((c,float(c["raw_s"][k])))
loose=[]; apart=[]
for c in C:
    if c["kind"]!="link": continue
    for k in(0,-1):
        v=c["nodes"][k]; p=c["p"][k]
        if v is None or not inn([p])[0]: continue
        o=[(q,s) for q,s in ends[v] if q is not c]
        if not o: loose.append((c["ways"][k][0],round(p[0]),round(p[1])))
        elif min(abs(np.interp(s,q["s"],q["h"])-c["h"][k]) for q,s in o)>.05: apart.append((c["ways"][k][0],round(p[0]),round(p[1])))
low=defaultdict(lambda:9.9)
CI={c["i"]:c for c in C}
for u,i,l,s in D["over"]:
    if u in CI and l in CI and inn([CI[u]["p"][i]])[0]:
        T={"main":1.15,"link":1.05,"road":.95,"path":.5,"rail":1.2}[CI[u]["kind"]]; low[u,l]=min(low[u,l],CI[u]["h"][i]-T-np.interp(s,CI[l]["s"],CI[l]["h"]))
tight=[(round(v,2),CI[u]["kind"],CI[u]["ways"][0][0],CI[l]["kind"],CI[l]["ways"][0][0]) for (u,l),v in low.items() if v<(2.9 if CI[l]["kind"]=="path" else 4.5)]
spans=blind=tun=0
for c in C:
    if c["kind"] not in("main","link","road"): continue
    for name in("bridge","tunnel"):
        e=np.flatnonzero(np.diff(np.concatenate([[0],c[name].astype(int),[0]])))
        for a,b in zip(e[::2],e[1::2]):
            if not inn([c["p"][(a+b-1)//2]])[0]: continue
            if name=="tunnel": tun+=1; continue
            spans+=1; blind+=not any(u==c["i"] and a-2<=i<=b+1 for u,i,_,_ in D["over"])
mb=[b for b in bad if b[1]!="road"]
cu=[]
for c in C:
    if c["kind"]=="main" and len(c["h"])>8:
        q=np.abs(np.gradient(np.gradient(c["h"],c["s"]),c["s"])); m=inn(c["p"])
        if m.any(): k=np.argmax(q*m); cu.append((round(1/max(1e-9,q[k])),str(c["ref"]),round(c["p"][k][0]),round(c["p"][k][1])))
narrow=[(round(float(c["median"][k]),2),c["ref"],round(c["p"][k][0]),round(c["p"][k][1])) for c in C if c["kind"]=="main" for k in np.flatnonzero(inn(c["p"])&(np.nan_to_num(c["median"],nan=9)<0.6))]
R={"km":{k:round(v,1) for k,v in by.items()},"squares":len(IN),"laneMetres":nn,"stepsMotorway":len(mb),"placesMotorway":len({(round(b[4]/60),round(b[5]/60)) for b in mb}),"worstMotorway":max([abs(b[0]) for b in mb],default=0),"stepsStreets":len(bad)-len(mb),"bridges":spans,"bridgesWithNothingKnownBelow":blind,"crossingsTooLow":len(tight),"tunnels":tun,"stationsMedianUnder60cm":len(narrow),"slipRoadsLoose":len(loose),"slipRoadsApart":len(apart),"steepest":round(gr*100,1),"tightestCrest":min(cu,default=None)}
print("SUM",json.dumps(R,default=float)); room.sort(); mr=[r for r in room if r[1]!="road" and r[0]<4.5]; print("under 4.5 m over motorway or slip road, whole paving:",len(mr),"points at",len({(r[2]//40,r[3]//40) for r in mr}),"places",mr[:3])
print("walls across a motorway or slip road:",len(walls),"in",len({(w[3]//30,w[4]//30) for w in walls}),"places",walls[:12])
json.dump(R|{"walls":walls,"steps":sorted(bad,key=lambda b:-abs(b[0])),"room":room[:200],"tight":tight,"loose":loose,"apart":apart,"crests":sorted(cu)},open(P+"/check.json","w"),default=float)
print("steps",sorted(mb,key=lambda b:-abs(b[0]))[:12]); print("room",room[:4]); print("tight",tight[:6]); print("loose",loose[:8],"apart",apart[:8]); print("crests",sorted(cu)[:4])
