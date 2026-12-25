"""Reads chosen members of the two-part FSD50K evaluation archive without merging or unpacking it."""
import struct,zlib,os,sys
class Split:
    def __init__(s,parts):
        s.p=parts; s.sz=[os.path.getsize(p) for p in parts]; s.start=[0]
        for z in s.sz: s.start.append(s.start[-1]+z)
        s.f=[open(p,'rb') for p in parts]; s.idx={}
        L=s.f[-1]; n=s.sz[-1]; L.seek(max(0,n-70000)); t=L.read(); i=t.rfind(b'PK\5\6')
        dn,cddisk,_,tot,size,off,_=struct.unpack('<HHHHIIH',t[i+4:i+22]); s.tot=tot
        j=t.rfind(b'PK\6\6')
        if j>=0: # zip64
            v=struct.unpack('<QHHIIQQQQ',t[j+4:j+56]); cddisk,tot,size,off=v[4],v[6],v[7],v[8]
        cd=s.read(s.start[cddisk]+off,size); q=0
        while cd[q:q+4]==b'PK\1\2':
            m,=struct.unpack('<H',cd[q+10:q+12]); cs,us,nl,xl,cl,dk=struct.unpack('<IIHHHH',cd[q+20:q+36]); lo,=struct.unpack('<I',cd[q+42:q+46])
            nm=cd[q+46:q+46+nl].decode(); s.idx[os.path.basename(nm)]=(dk,lo,m,cs,us); q+=46+nl+xl+cl
    def read(s,a,n):
        out=b''
        for k,f in enumerate(s.f):
            if a<s.start[k+1] and n>0 and a>=s.start[k]:
                f.seek(a-s.start[k]); b=f.read(min(n,s.start[k+1]-a)); out+=b; a+=len(b); n-=len(b)
        return out
    def get(s,name):
        dk,lo,m,cs,us=s.idx[name]; a=s.start[dk]+lo; h=s.read(a,30); assert h[:4]==b'PK\3\4'
        nl,xl=struct.unpack('<HH',h[26:30]); d=s.read(a+30+nl+xl,cs)
        d=zlib.decompress(d,-15) if m==8 else d; assert len(d)==us; return d
if __name__=='__main__':
    z=Split(['fsd/FSD50K.eval_audio.z01','fsd/FSD50K.eval_audio.zip']); os.makedirs('sel',exist_ok=True); n=0
    for i in sys.argv[1:]:
        for i in i.split():
            o=f'sel/{i}.wav'
            if not os.path.exists(o): open(o,'wb').write(z.get(i+'.wav')); n+=1
    print(len(z.idx),'members;',n,'written')
