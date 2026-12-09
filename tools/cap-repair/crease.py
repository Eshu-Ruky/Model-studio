import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
d=np.load('v11.npz')
toG=lambda v: np.c_[v[:,0], v[:,2], -v[:,1]]
V=[];F=[];lab=[];off=0
for i in range(1,6):
    v=toG(d[f'crown_panel_{i}__v']); f=d[f'crown_panel_{i}__f']; V.append(v);F.append(f+off);lab.append(np.full(len(v),i));off+=len(v)
V=np.vstack(V);F=np.vstack(F);lab=np.concatenate(lab)
# weld
key=np.round(V/2e-4).astype(np.int64); _,inv=np.unique(key,axis=0,return_inverse=True); inv=inv.ravel()
W=np.zeros((inv.max()+1,3)); W[inv]=V; FF=inv[F]; L=np.zeros(len(W),int); L[inv]=lab
n=len(W); e=np.r_[FF[:,[0,1]],FF[:,[1,2]],FF[:,[2,0]]]; e=np.r_[e,e[:,::-1]]
A=coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(n,n)).tocsr(); A.data[:]=1
deg=np.asarray(A.sum(1)).ravel(); lap=(A@W)/np.maximum(deg,1)[:,None]-W
fn=np.cross(W[FF[:,1]]-W[FF[:,0]],W[FF[:,2]]-W[FF[:,0]]); vn=np.zeros_like(W)
for k in range(3): np.add.at(vn,FF[:,k],fn)
vn/=np.linalg.norm(vn,axis=1,keepdims=True)+1e-12
H=(lap*vn).sum(1)   # >0 concave (valley) <0 ridge
np.savez('crease.npz',W=W,H=H,L=L,vn=vn)
print('verts',n,'H pct',np.percentile(H,[1,5,50,95,99]).round(5))
# cross-sections: at heights, along ring around crown axis, sample H vs angle
C=np.array([0,-0.22])
for y in [0.0,0.15,0.3]:
    m=np.abs(W[:,1]-y)<0.004
    ph=np.degrees(np.arctan2(W[m,0],W[m,2]-C[1])); h=H[m]; l=L[m]
    o=np.argsort(ph); ph,h,l=ph[o],h[o],l[o]
    # label transitions
    tr=[(round(ph[i],1),l[i-1],l[i]) for i in range(1,len(ph)) if l[i]!=l[i-1] and abs(ph[i]-ph[i-1])<2]
    # strongest valleys: bin 1deg, mean H
    b=np.round(ph).astype(int); acc={}
    for bb,hh in zip(b,h): acc.setdefault(bb,[]).append(hh)
    prof=sorted((k,np.mean(v)) for k,v in acc.items())
    top=sorted(prof,key=lambda x:-x[1])[:12]
    print(f'y={y}: label changes',[t for t in tr][:20]); print('   strongest valleys (deg,H):',sorted([(k,round(v,5)) for k,v in top]))
