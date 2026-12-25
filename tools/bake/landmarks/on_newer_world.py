"""on_newer_world.py ADD OLDBASE NEWBASE OUT : my files (made over OLDBASE) as an addition on NEWBASE; manifests merged entry by entry; tunnel boxes under the theatre out
(only if its square changed). OLDBASE may be the old world with my last addition laid over it."""
import hashlib,json,os,re,shutil,struct,sys
import numpy as np
from shapely.geometry import Polygon,Point
A,E,W,D=[a.rstrip('/')+'/' for a in sys.argv[1:5]]
h=lambda p:hashlib.md5(open(p,'rb').read()).hexdigest() if os.path.exists(p) else 'new'
assert not os.path.exists(D)
def put(f,b):
    os.makedirs(os.path.dirname(D+f),exist_ok=True); open(D+f,'wb').write(b)
def key(x): return x.get('id') or x.get('name') if isinstance(x,dict) else None
def merge(o,m,n,path=''):
    """what changed from o to m, applied to n"""
    if o==m or path in ('manifest.json:houses/bytes/','manifest.json:barriers/bytes/'): return n  # these sums are counted from the files below
    if isinstance(o,dict) and isinstance(m,dict) and isinstance(n,dict):
        r=dict(n)
        for k in m:
            if k not in o:
                assert k not in n or n[k]==m[k],path+k; r[k]=m[k]
            elif o[k]!=m[k]: r[k]=merge(o[k],m[k],n[k],path+k+'/')
        for k in o:
            if k not in m: r.pop(k,None)
        return r
    if isinstance(o,list) and isinstance(m,list) and isinstance(n,list) and all(key(x) for x in o+m+n) and len({key(x) for x in m})==len(m):
        O={key(x):x for x in o}; N={key(x):x for x in n}; M={key(x):x for x in m}
        assert not set(O)-set(M),path+'entries gone'
        return [merge(O[k],M[k],N[k],path+k+'/') if k in M and k in O else N[k] for k in N]+[x for k,x in M.items() if k not in O]
    assert o==n,f'both sides changed {path}: {str(o)[:80]} | {str(m)[:80]} | {str(n)[:80]}'
    return m
files=[l.split('\t')[0] for l in open(A+'FILES.txt').read().splitlines()[1:]]
def soup(p):
    b=open(p,'rb').read(); nv,nt=struct.unpack('<II',b[:8]); return np.frombuffer(b,'<f4',nv*3,8).reshape(-1,3),np.frombuffer(b,'<u4',nt*3,8+nv*12).reshape(-1,3)
def append(f):
    """the new base only added triangles to a collision file that I change too: the same ones go behind mine"""
    P,I=soup(E+f); Q,J=soup(W+f); n=len(I); assert len(J)>=n and np.array_equal(P[I],Q[J[:n]]),('base changed, not only added to',f)
    M,K=soup(A+f); X=Q[J[n:]].reshape(-1,3); I=np.concatenate([K,np.arange(len(X)).reshape(-1,3)+len(M)]).astype('<u4'); M=np.concatenate([M,X]).astype('<f4')
    put(f,struct.pack('<II',len(M),len(I))+M.tobytes()+I.tobytes()); both[f.split('/')[1]]=len(I); print('both in',f,': added behind mine',len(X)//3)
both={}
todo=[f for f in files if h(A+f)!=h(E+f)]
mani=[f for f in todo if f in ('manifest.json','landmarks.json','overview/manifest.json')]
for f in todo:
    if f in mani: continue
    if h(W+f)!=h(E+f) and f.endswith('buildings_col.bin'): append(f); continue
    assert h(W+f)==h(E+f),('base changed',f); put(f,open(A+f,'rb').read())
C='tiles/-12_-18/buildings_col.bin'; G='bridges/-12_-18/bridges.glb'; theatre=C in todo  # done already when the theatre's square is as in OLDBASE
if theatre:
    # the tunnel boxes
    t=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'schauspielhaus.py')).read()
    L=Polygon([(float(a)-5760,float(b)-8535) for a,b in (p.split(',') for p in re.search(r'LOW = """(.*?)"""',t)[1].split())]).buffer(3.5)
    G='bridges/-12_-18/bridges.glb'; b=bytearray(open(W+G,'rb').read()); n=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+n]); o=28+n; gone=set(); cnt=0
    rnd=lambda c:tuple(np.round(c*20).astype(int))
    for nd in j['nodes']:
        if 'mesh' not in nd or not (nd.get('name') or '').startswith('concrete_light'): continue
        assert not {'translation','scale','rotation','matrix'}&set(nd) 
        for pr in j['meshes'][nd['mesh']]['primitives']:
            a=j['accessors'][pr['attributes']['POSITION']]; v=j['bufferViews'][a['bufferView']]; assert a['componentType']==5126
            s=v.get('byteStride',12); q=o+v.get('byteOffset',0)+a.get('byteOffset',0)
            P=np.array([struct.unpack_from('<3f',b,q+i*s) for i in range(a['count'])])
            a=j['accessors'][pr['indices']]; v=j['bufferViews'][a['bufferView']]; dt={5123:'<u2',5125:'<u4'}[a['componentType']]; q=o+v.get('byteOffset',0)+a.get('byteOffset',0)
            I=np.frombuffer(bytes(b[q:q+a['count']*np.dtype(dt).itemsize]),dt).reshape(-1,3).copy(); T=P[I]
            k=np.array([L.contains(Point(x,z)) and all(L.buffer(4).contains(Point(p[0],p[2])) for p in tr) for (x,_,z),tr in zip(T.mean(1),T)])
            cnt+=k.sum(); gone|={(rnd(c),) for c in T[k].mean(1)}; I[k]=I[k][:,:1]; r=I.astype(dt).tobytes(); b[q:q+len(r)]=r
    put(G,bytes(b)); print('drawn tunnel faces out',cnt)
    C='tiles/-12_-18/buildings_col.bin'; c=open(D+C,'rb').read(); nv,nt=struct.unpack('<II',c[:8]); P=np.frombuffer(c,'<f4',nv*3,8).reshape(-1,3); I=np.frombuffer(c,'<u4',nt*3,8+nv*12).reshape(-1,3)
    near=lambda c:any((tuple(np.add(rnd(c),(i,l,m))),) in gone for i in (-1,0,1) for l in (-1,0,1) for m in (-1,0,1))
    M=P[I].astype(float).mean(1); box=(M[:,0]>-5800)&(M[:,0]<-5708)&(M[:,2]>-8590)&(M[:,2]<-8490)&(M[:,1]<39.5)
    k=np.array([bool(x) and near(m) for x,m in zip(box,M)]); J=I[~k]; u,inv=np.unique(J,return_inverse=True); Q=P[u]; J=inv.reshape(-1,3).astype('<u4')
    put(C,struct.pack('<II',len(Q),len(J))+Q.astype('<f4').tobytes()+J.tobytes()); print('solid tunnel faces out',k.sum())
for f in mani:
    raw=open(A+f).read(); o,m,n=json.load(open(E+f)),json.loads(raw),json.load(open(W+f))
    if f=='manifest.json':  # size and count of a file that both changed come from the file itself
        for w in (o,m,n):
            for e in w['tiles']:
                if e['id'] in both: e['files']['buildings_col.bin']=e['tris']=0
    r=merge(o,m,n,f+':')
    if f=='manifest.json':
        for e in r['tiles']:
            if e['id'] in both: e['tris']=both[e['id']]; e['files']['buildings_col.bin']=os.path.getsize(D+f"tiles/{e['id']}/buildings_col.bin")
        if theatre:
            e=next(x for x in r['tiles'] if x['id']=='-12_-18'); assert C.split('/')[-1] in e['files']; e['files']['buildings_col.bin']=os.path.getsize(D+C); e['tris']=len(J)
        import glob
        for k,g in (('houses','houses/*/*'),('barriers','barriers/*.json')):
            R={os.path.relpath(p,W) for p in glob.glob(W+g)}|{q for q in todo if q.startswith(k+'/')}; was=json.load(open(W+f))[k]['bytes']; now=sum(os.path.getsize(p) for p in glob.glob(W+g))
            assert was==now,(k,'the base does not state the size of its files',was,now)
            r[k]['bytes']=sum(os.path.getsize(D+q if os.path.exists(D+q) else W+q) for q in R); print(k,'bytes counted',r[k]['bytes'],'base',was)
    ind=raw[1:2]=='\n'; put(f,json.dumps(r,ensure_ascii=False,separators=(', ',': ') if '": ' in raw[:300] else (',',':'),indent=1 if ind else None).encode())
    print('merged',f,os.path.getsize(D+f),'was',os.path.getsize(W+f))
rows=[(f,os.path.getsize(D+f),h(D+f),h(W+f)) for f in sorted(todo+[G]*theatre)]
open(D+'FILES.txt','w').write('file\tbytes\tmd5\tmd5 of the file it replaces\n'+''.join('\t'.join(map(str,r))+'\n' for r in rows))
print(len(rows),'files',round(sum(r[1] for r in rows)/1e6,1),'MB, new',sum(r[3]=='new' for r in rows)); print([x['name'] for x in json.load(open(D+'manifest.json'))['landmarks']])
