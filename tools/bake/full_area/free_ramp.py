# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2"]
# ///
"""Frees the ramp from the Rheinufertunnel to Ernst-Gnoss-Strasse (w1507489660, w421060200) in tile -15_-15 of a finished copy.

Two stray heights had put a cone and walls across the lane. Writes only the changed files, FILES.txt and a manifest with right sums to --out.

  uv run tools/bake/full_area/free_ramp.py --world DIR --out NEWDIR
"""
import argparse, sys, json, struct, hashlib, os
from pathlib import Path

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--out", type=Path, required=True)
args = ap.parse_args()
DT={5121:"u1",5123:"<u2",5125:"<u4",5126:"<f4",5120:"i1",5122:"<i2"}; NC={"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4}
def load(p):
    b=open(p,"rb").read(); n=struct.unpack_from("<I",b,12)[0]; return b,json.loads(b[20:20+n]),28+n
def view(b,doc,base,i,typ=None):
    q=doc["accessors"][i]; v=doc["bufferViews"][q["bufferView"]]; t=np.dtype(DT[q["componentType"]]); w=NC[q["type"]]
    return np.ndarray((q["count"],w),t,b,base+v.get("byteOffset",0)+q.get("byteOffset",0),(v.get("byteStride") or t.itemsize*w,t.itemsize))
W=args.world; O=args.out; t="-15_-15"; new={}
h=np.fromfile(W/f"tiles/{t}/height.bin","<f4").reshape(251,251).copy(); print("height",h[150,85],h[151,87]); h[150,85]=36.42; h[151,87]=36.65;
for r_,c_,y_ in((151,86,36.66),(151,85,36.52),(150,85,36.55),(150,86,36.60),(150,87,36.60),(149,86,36.50),(152,86,36.44),(152,87,36.60)): h[r_,c_]=y_  # the ground meets the end of the ramp's plate
new[f"tiles/{t}/height.bin"]=h.astype("<f4").tobytes()
def ground(p,h=None):
    h=globals()['h'] if h is None else h
    fx,fz=(p[...,0]+7500)/2,(p[...,2]+7500)/2; j,i=np.clip(fx.astype(int),0,249),np.clip(fz.astype(int),0,249); u,v=fx-j,fz-i
    return np.where(u+v<=1,h[i,j]*(1-u-v)+h[i,j+1]*u+h[i+1,j]*v,h[i+1,j+1]*(u+v-1)+h[i,j+1]*(1-v)+h[i+1,j]*(1-u))
inb=lambda m,x0,x1,z0,z1:(m[...,0]>x0)&(m[...,0]<x1)&(m[...,2]>z0)&(m[...,2]<z1)
h0=np.fromfile(W/f'tiles/{t}/height.bin','<f4').reshape(251,251)
lower=lambda P:P.copy()  # the side wall up to 44 m carries the footway above: it stays
def drop(T,name):
    m=T.mean(1); n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); ny=np.abs(n[:,1])/np.linalg.norm(n,axis=1).clip(1e-9); over=(T[:,:,1]-ground(T)).max(1)
    asph=name in("drive_asphalt_01","solid"); k=np.zeros(len(T),bool)
    if name in("drive_asphalt_01","concrete_light_01","solid"): k|=inb(T,-7328.2,-7325.2,-7204.5,-7200.1).all(1)&(T[:,:,1].min(1)>41.2)&(T[:,:,1].max(1)<43.4)
    if asph: k|=inb(T,-7324.6,-7323.9,-7200.2,-7198.8).all(1)&(T[:,:,1].max(1)>37.2)&(T[:,:,1].max(1)<38)
    if name in("drive_asphalt_01","pave_slabs_01","solid"): k|=inb(m,-7382.5,-7366,-7127.5,-7108)&(ny>.02)&(ny<.75)&(over>.4)&(T[:,:,1].max(1)<41)
    return k
f=f"bridges/{t}/bridges.glb"; b,d,o=load(W/f); b=bytearray(b); seen=[]
for nd in d["nodes"]:
    if "mesh" not in nd: continue
    S,Tr=np.array(nd.get("scale",[1,1,1]),float),np.array(nd.get("translation",[0,0,0]),float)
    for q in d["meshes"][nd["mesh"]]["primitives"]:
        nm=nd["name"]; pv=view(b,d,o,q["attributes"]["POSITION"]); iv=view(b,d,o,q["indices"]); P=pv*S+Tr; I=iv[:,0].reshape(-1,3).astype(int).copy()
        k=drop(P[I],nm)
        if k.any(): seen+=[P[x] for x in I[k]]; I[k]=I[k][:,:1]; iv[:,0]=I.ravel(); print("bridges",nm,"faces out",int(k.sum()))
        if nm=="concrete_light_01":
            L=lower(P); c=np.abs(L-P).max(1)>.02
            if c.any(): 
                q2=np.round((L[c]-Tr)/S) if pv.dtype.kind in"iu" else (L[c]-Tr)/S; pv[c]=q2; print("bridges",nm,"wall corners lowered",int(c.sum()),"from",P[c,1].max().round(1),"to",L[c,1].max().round(1))
new[f]=bytes(b)
f=f"tiles/{t}/buildings_col.bin"; r=(W/f).read_bytes(); nv,nt=struct.unpack_from("<II",r); P=np.frombuffer(r,"<f4",nv*3,8).reshape(-1,3).copy(); I=np.frombuffer(r,"<u4",nt*3,8+12*nv).reshape(-1,3).copy()
T=P[I].astype(float); k=drop(T,"solid"); key=lambda T:{tuple(sorted(tuple(np.round(p*5).astype(int)) for p in q)) for q in T}
print("solids out",int(k.sum()),"of",nt,"drawn out",len(seen)); I=I[~k]; L=lower(P); c=np.abs(L-P).max(1)>.02
used=np.isin(np.arange(nv),I[(np.linalg.norm(P[I]-P[I].mean(1,keepdims=True),axis=2).max(1)<8)]); c&=used; print("solid corners lowered",int(c.sum())); P[c]=L[c]
new[f]=struct.pack("<II",nv,len(I))+P.astype("<f4").tobytes()+I.astype("<u4").tobytes()
bad=lambda y:"w1507489660" in str(y) or "w23545589" in str(y)
f=f"barriers/{t}.json"; j=json.loads((W/f).read_text()); n=len(j["runs"]); j["runs"]=[x for x in j["runs"] if not bad(x.get("why"))]; print("barriers out",n-len(j["runs"])); new[f]=json.dumps(j,ensure_ascii=False,separators=(",",":")).encode()
f=f"tiles/{t}/data.json"; j=json.loads((W/f).read_text())
for x in j["roads"]:
    if x.get("blocked") and any(bad(y.get("why")) for y in x["blocked"]):
        x["blocked"]=[y for y in x["blocked"] if not bad(y.get("why"))]
        if not x["blocked"]: del x["blocked"]
new[f]=json.dumps(j,ensure_ascii=False,separators=(",",":")).encode()
roadgone=[]
lane=np.array([[-7341.2,-7163.1],[-7336.3,-7182.7],[-7333.1,-7188.4],[-7326.8,-7197.2],[-7321.4,-7203.7]])
def off(p):
    r=np.full(p.shape[:-1],9e9)
    for A,B in zip(lane,lane[1:]):
        u=B-A; s_=np.clip(((p[...,[0,2]]-A)@u)/(u@u),0,1); r=np.minimum(r,np.linalg.norm(p[...,[0,2]]-A-s_[...,None]*u,axis=-1))
    return r
def settle(P,up=False):
    g0,g1=ground(P,h0),ground(P); k=(g0-g1>.03)&(np.abs(P[:,1]-g0)<.6)|up&(g1-g0>.005)&(np.abs(P[:,1]-g0)<.3); Q=P.copy(); Q[k,1]-=(g0-g1)[k]; return Q,k
for g in(f"roads/{t}/roads.glb",f"roads/{t}/markings.glb",f"bridges/{t}/bridges.glb"):
    b2,d2,o2=load(W/g) if g not in new else (new[g],d,o); b2=bytearray(b2); ch=0
    for nd in d2["nodes"]:
        for q in d2["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else ():
            S,Tr=np.array(nd.get("scale",[1,1,1]),float),np.array(nd.get("translation",[0,0,0]),float); pv=view(b2,d2,o2,q["attributes"]["POSITION"]); P2=pv*S+Tr; Q,k=settle(P2,g.startswith("roads")); c0="concrete" in nd["name"]
            if nd["name"] in("road_asphalt_01","drive_asphalt_01","mark_line_01"):
                e=Q[:,1]-ground(Q); k2=(off(Q)<4.2)&(Q[:,2]<-7193)&(Q[:,2]>-7207)&(e>.2)&(e<1.6); Q[k2,1]=ground(Q)[k2]+(.05 if "mark" in nd["name"] else .025); k=k|k2
            if k.any() and not c0: pv[k]=np.round((Q[k]-Tr)/S) if pv.dtype.kind in "iu" else (Q[k]-Tr)/S; ch+=int(k.sum()); print("settled",g,nd["name"],int(k.sum()),pv.dtype)
            iv=view(b2,d2,o2,q["indices"]); I_=iv[:,0].reshape(-1,3).astype(int); T=(pv*S+Tr)[I_]; m=T.mean(1); n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); ny=np.abs(n[:,1])/np.linalg.norm(n,axis=1).clip(1e-9)
            if g.startswith("roads") and nd["name"] in("path_paving_01","bank_paved_01","pave_blocks_01"):  # paving that falls from the upper level across the lane
                x=(off(m)<3.6)&(m[:,2]<-7193)&(m[:,2]>-7205)&(T[:,:,1].max(1)-ground(m)>.3)&(m[:,1]-ground(m)<8)
                if x.any(): roadgone+=[T[y] for y in np.flatnonzero(x)]; I_[x]=I_[x][:,:1]; iv[:,0]=I_.ravel(); ch+=int(x.sum()); T=(pv*S+Tr)[I_]; m=T.mean(1); print("  paving out of the lane",nd["name"],int(x.sum()))
            z=(ny>=0)&(np.ptp(T,axis=1).max(1)>.05)&(off(m)<3.6)&(m[:,2]<-7190)&(m[:,2]>-7205)&(T[:,:,1].max(1)-ground(m)>.3)&(m[:,1]-ground(m)<4.2)
            if z.any() and nd["name"]=="road_asphalt_01": print([q_.round(2).tolist() for q_ in T[z]])
            if z.any(): print("   IN THE LANE",g,nd["name"],int(z.sum()),[(x.round(1).tolist(),round(float(y),2),round(float(w_),1)) for x,y,w_ in zip(m[z],ny[z],off(m)[z])][:12])
    if ch: new[g]=bytes(b2)
g=f"roads/{t}/collision.bin"; r=(W/g).read_bytes(); rv,rt=struct.unpack_from("<II",r); RP=np.frombuffer(r,"<f4",rv*3,8).reshape(-1,3).copy(); RI=np.frombuffer(r,"<u4",rt*3,8+12*rv).reshape(-1,3).copy()
Q,k=settle(RP.astype(float),True); T=Q[RI]; m=T.mean(1); near=lambda T:(off(T.mean(1))<3.6)&(T.mean(1)[:,2]<-7193)&(T.mean(1)[:,2]>-7205)&(T[:,:,1].max(1)-ground(T.mean(1))>.3)&(T.mean(1)[:,1]-ground(T.mean(1))<8)
G=np.array([q.mean(0) for q in roadgone]); z=near(T); lone=[bool(len(G)) and np.linalg.norm(G-x,axis=1).min()<.6 for x in m[z]]
print("roads solid: settled",int(k.sum()),"in the lane",int(z.sum()),"of them paving",sum(lone),[q.round(1).tolist() for q,l in zip(T[z],lone) if not l][:6]); RP[k]=Q[k]; idx=np.flatnonzero(z)[np.array(lone,bool)] if z.any() else []; keep=np.ones(rt,bool); keep[idx]=False
if k.any() or len(idx): new[g]=struct.pack("<II",rv,int(keep.sum()))+RP.astype("<f4").tobytes()+RI[keep].astype("<u4").tobytes()
P3=np.frombuffer(new[f"tiles/{t}/buildings_col.bin"],"<f4",nv*3,8).reshape(-1,3); T=P3[np.frombuffer(new[f"tiles/{t}/buildings_col.bin"],"<u4",-1,8+12*nv).reshape(-1,3)].astype(float); m=T.mean(1)
z=(off(m)<3.6)&(m[:,2]<-7185)&(m[:,2]>-7205)&(T[:,:,1].max(1)-ground(m)>.3)&(m[:,1]-ground(m)<4.2); print("SOLID IN THE LANE",int(z.sum()),[(q.round(1).tolist()) for q in T[z]][:12])
man=json.loads((W/"manifest.json").read_text()); print({k:{a:v for a,v in man[k].items() if a not in("tiles","path")} for k in("houses","roads","bridges","barriers")} if 1 else 0)

old={k:(W/k).stat().st_size for k in new}; tt=next(x for x in man["tiles"] if x["id"]==t); told=[]
for k,v in new.items():
    n_=k.split("/")[-1]
    if k.startswith("tiles/"): 
        if tt["files"].get(n_)!=len(v): told.append(f"tiles[{t}].files.{n_}: {tt['files'].get(n_)} -> {len(v)}"); tt["files"][n_]=len(v)
if tt["tris"]!=len(I): told.append(f"tiles[{t}].tris: {tt['tris']} -> {len(I)}"); tt["tris"]=len(I)
for part in("houses","roads","bridges","barriers"):
    tot=sum(x.stat().st_size for x in (W/part).rglob("*") if x.is_file())+sum(len(v)-old[k] for k,v in new.items() if k.startswith(part+"/")); told.append(f"{part}.bytes: {man[part]['bytes']} -> {tot} ({tot-man[part]['bytes']:+d})"); man[part]["bytes"]=tot
print(*told,sep="\n")
new["manifest.json"]=json.dumps(man,separators=(",",":"),ensure_ascii=False).encode()
import shutil
if (O/".mine").exists(): shutil.rmtree(O)
for k,v in new.items(): p=O/k; p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(v)
(O/".mine").write_text("")
md=lambda x:hashlib.md5(x).hexdigest()
(O/"FILES.txt").write_text("file\tbytes\tmd5\tmd5 of the file it replaces\n"+"".join(f"{k}\t{len(v)}\t{md(v)}\t{md((W/k).read_bytes())}\n" for k,v in sorted(new.items())))
# solids: only the ramp and the mouth may differ
from collections import Counter
def tr(b): 
    a_,c_=struct.unpack_from("<II",b); p=np.frombuffer(b,"<f4",a_*3,8).reshape(-1,3); i=np.frombuffer(b,"<u4",c_*3,8+12*a_).reshape(-1,3); return Counter(tuple(np.round(q.ravel(),3)) for q in p[i])
A,Bx=tr((W/f"tiles/{t}/buildings_col.bin").read_bytes()),tr(new[f"tiles/{t}/buildings_col.bin"]); gone=np.array([k for k in (A-Bx).elements()]).reshape(-1,3,3); print("solids only in 3e",len(gone),"only in mine",sum((Bx-A).values()))
c_=gone.mean(1); r_=np.linalg.norm(c_[:,[0,2]]-[-7327,-7202],axis=1)<8; print("at the ramp",int(r_.sum()),c_[r_].min(0).round(1),c_[r_].max(0).round(1),"at the mouth",int((~r_).sum()),c_[~r_].min(0).round(1),c_[~r_].max(0).round(1))
print((O/"FILES.txt").read_text())
