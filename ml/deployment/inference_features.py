import numpy as np

def v2_presence(a):
    # 80 coordinate triplets: hands, pose, face. Face presence is inferred from nonzero coordinates.
    face=np.any(a[...,201:240]!=0,axis=-1,keepdims=True)
    return np.concatenate([np.repeat(a[...,240:241]>0.5,21,axis=-1),np.repeat(a[...,241:242]>0.5,21,axis=-1),np.repeat(a[...,242:243]>0.5,25,axis=-1),np.repeat(face,13,axis=-1)],axis=-1)

def v2_features(a,mode):
    a=np.asarray(a,dtype=np.float32)
    if mode=='base': return a.copy()
    coords=a[...,:240].reshape(*a.shape[:-1],80,3)
    mask=v2_presence(a)
    rel=[]
    for start in (0,21):
        hand=coords[...,start:start+21,:]
        rel.append(((hand-hand[...,:1,:])*mask[...,start:start+21,None]).reshape(*a.shape[:-1],63))
    parts=[a,*rel,mask[...,67:68].astype(np.float32)]
    if mode=='motion':
        vel=np.zeros_like(coords)
        vel[:,1:]=(coords[:,1:]-coords[:,:-1])*(mask[:,1:]&mask[:,:-1])[...,None]
        parts.append(vel.reshape(*a.shape[:-1],240))
    return np.concatenate(parts,axis=-1).astype(np.float32)


def v3_features(a,mode):
    base=v2_features(a,'motion')
    if mode=='motion': return base
    p=a[...,:240].reshape(*a.shape[:-1],80,3); m=v2_presence(a)
    parts=[base]
    edges=[(0,1),(1,2),(2,3),(3,4),(0,5),(5,6),(6,7),(7,8),(0,9),(9,10),(10,11),(11,12),(0,13),(13,14),(14,15),(15,16),(0,17),(17,18),(18,19),(19,20)]
    for start in (0,21):
        h=p[...,start:start+21,:]; valid=m[...,start:start+1]
        vec=np.stack([h[...,j,:]-h[...,i,:] for i,j in edges],axis=-2)
        vec=vec/np.maximum(np.linalg.norm(vec,axis=-1,keepdims=True),1e-5)
        parts.append((vec*valid[...,None]).reshape(*a.shape[:-1],60))
        angles=[]
        for finger in (1,5,9,13,17):
            for j in (finger+1,finger+2):
                u=h[...,j-1,:]-h[...,j,:]; v=h[...,j+1,:]-h[...,j,:]
                angles.append(np.sum(u*v,axis=-1)/np.maximum(np.linalg.norm(u,axis=-1)*np.linalg.norm(v,axis=-1),1e-5))
        parts.append(np.stack(angles,axis=-1)*valid)
    # Pose starts at 42; MediaPipe shoulder indices 11 and 12, face starts at 67.
    scale=np.linalg.norm(p[...,53,:]-p[...,54,:],axis=-1)
    scale=np.where(m[...,53]&m[...,54]&(scale>1e-4),scale,1.)
    distances=[]
    for i,j in [(0,21),(0,53),(21,54),(0,67),(21,67),(8,29),(4,8),(25,29)]:
        distances.append(np.clip(np.linalg.norm(p[...,i,:]-p[...,j,:],axis=-1)/scale,0,10)*(m[...,i]&m[...,j]))
    parts.append(np.stack(distances,axis=-1))
    acc=np.zeros_like(p); acc[:,2:]=(p[:,2:]-2*p[:,1:-1]+p[:,:-2])*(m[:,2:]&m[:,1:-1]&m[:,:-2])[...,None]
    parts.append(acc.reshape(*a.shape[:-1],240))
    return np.concatenate(parts,axis=-1).astype('float32')
