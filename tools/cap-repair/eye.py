import numpy as np, json
from scipy.cluster.vq import kmeans2
d=np.load('v10.npz'); v=d['eyelets__v']; f=d['eyelets__f']
# blender -> gltf: (x, z, -y)
g=np.c_[v[:,0], v[:,2], -v[:,1]]
np.random.seed(0); c,l=kmeans2(g,4,minit='++',seed=1)
out=[]
for k in range(4):
    P=g[l==k]; ctr=P.mean(0); u,s,vt=np.linalg.svd(P-ctr); n=vt[2]
    if np.dot(n,ctr-np.array([0,-0.2,-0.22]))<0: n=-n
    r=np.linalg.norm((P-ctr)-np.outer((P-ctr)@n,n),axis=1)
    out.append(dict(c=ctr.round(4).tolist(),n=n.round(3).tolist(),rmax=float(r.max().round(4)),rmed=float(np.median(r).round(4)),cnt=int(len(P))))
print(json.dumps(out,indent=0))
json.dump(out,open('eyes.json','w'))
