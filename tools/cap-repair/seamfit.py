import numpy as np, json
from scipy.spatial import cKDTree
z=np.load('crease.npz'); W,H,L,vn=z['W'],z['H'],z['L'],z['vn']
C=np.array([0,-0.22])
rad=np.c_[W[:,0],np.zeros(len(W)),W[:,2]-C[1]]; rad/=np.linalg.norm(rad,axis=1,keepdims=True)+1e-9
outer=(vn*rad).sum(1)>0.2
t=cKDTree(W); Hs=np.array([H[i].mean() for i in t.query_ball_point(W,0.004)])   # 4 mm smoothing
ph=np.degrees(np.arctan2(W[:,0],W[:,2]-C[1]))
out={}
for name,th in [('front_L',-56),('front_R',56),('side_L',-117),('side_R',117),('back',180)]:
    a=(ph-th+180)%360-180   # angle relative to nominal
    rows=[]
    for y0 in np.arange(-0.285,0.44,0.01):
        m=outer&(np.abs(W[:,1]-y0)<0.006)&(np.abs(a)<12)
        if m.sum()<20: continue
        aa,hh=a[m],Hs[m]
        # 1-degree bins, pick the deepest valley bin, refine by weighted mean within +-1.5 deg
        bins=np.round(aa).astype(int); prof={b:hh[bins==b].mean() for b in np.unique(bins)}
        b=max(prof,key=prof.get)
        k=np.abs(aa-b)<1.5; w=np.clip(hh[k],0,None)+1e-9
        rows.append((y0,float((aa[k]*w).sum()/w.sum()),prof[b]))
    R=np.array(rows); y,da=R[:,0],R[:,1]
    keep=np.ones(len(y),bool)
    for it in range(3):
        c=np.polyfit(y[keep],da[keep],3); res=np.abs(np.polyval(c,y)-da); keep=res<max(2.0,2.5*np.median(res[keep]))
    out[name]={'nominal':th,'coef':c.tolist(),'ymin':float(y.min()),'ymax':float(y.max())}
    print(f'{name:8s} nominal {th:4d}  offset at y=-0.25/0.0/0.2/0.4: '+' '.join(f'{np.polyval(c,v):+.1f}' for v in (-0.25,0,0.2,0.4))+f'  kept {keep.sum()}/{len(y)}  median resid {np.median(np.abs(np.polyval(c,y)-da)[keep]):.2f} deg')
json.dump(out,open('seams.json','w'),indent=1)
