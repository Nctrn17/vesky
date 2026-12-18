"""Audit local de Vesky. Aucun gabarit biométrique ni recadrage enregistré."""
import json
from pathlib import Path
import sys
import time
import cv2
import numpy as np
import onnxruntime as rt

base = Path(sys.argv[1])
cv2.setNumThreads(1)
rt.set_default_logger_severity(3)
opts = rt.SessionOptions()
audit = '--audit' in sys.argv
shuffle = '--permutations' in sys.argv
opts.intra_op_num_threads = 2 if audit or shuffle else 3
opts.inter_op_num_threads = 1

def session(file):
    return rt.InferenceSession(str(file), opts, providers=['CPUExecutionProvider'])

det = session(base.parent/'modeles/scrfd/scrfd_500m_kps.onnx')
names = ('sface',) if audit or shuffle else ('sface','w600k_mbf','w600k_r50')
models = {name:session(base/(name+'.onnx')) for name in names}
target = np.float32([[38.2946,51.6963],[73.5318,51.5014],[56.0252,71.7366],
                     [41.5493,92.3655],[70.7299,92.2041]])

def detect(img):
    h,w = img.shape[:2]
    scale = min(1.,1280/max(w,h))
    im = cv2.resize(img,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
    im = cv2.copyMakeBorder(im,0,-im.shape[0]%32,0,-im.shape[1]%32,cv2.BORDER_CONSTANT)
    blob = cv2.dnn.blobFromImage(im,1/128,mean=(127.5,)*3,swapRB=True)
    out = det.run(None,{'input.1':blob})
    boxes,scores,points = [],[],[]
    for k,stride in enumerate((8,16,32)):
        for idx in np.flatnonzero(out[k][:,0]>=.60):
            y,x = divmod(int(idx)//2,im.shape[1]//stride)
            l,t,r,b = out[k+3][idx]
            if (l+r)*stride/scale < 40:
                continue
            boxes.append([float(a*stride/scale) for a in (x-l,y-t,l+r,t+b)])
            scores.append(float(out[k][idx,0]))
            points.append(np.float32((out[k+6][idx].reshape(5,2)+[x,y])*stride/scale))
    return [(boxes[i],points[i]) for i in cv2.dnn.NMSBoxes(boxes,scores,.59,.35)]

def iou(a,b):
    x,y,w,h=a
    u,v,s,t=b
    area=max(0,min(x+w,u+s)-max(x,u))*max(0,min(y+h,v+t)-max(y,v))
    return area/(w*h+s*t-area)

def match(box,faces):
    pairs=sorted(((iou(box,f[0]),i) for i,f in enumerate(faces)),reverse=True)
    if not pairs or pairs[0][0]<.35 or (len(pairs)>1 and pairs[1][0]>.25):
        return None
    return faces[pairs[0][1]]

def crop(img,face):
    transform,_=cv2.estimateAffinePartial2D(face[1],target,method=cv2.LMEDS)
    if transform is None:
        raise ValueError('Alignement')
    return cv2.warpAffine(img,transform,(112,112))

def norm(x):
    return x/np.maximum(np.linalg.norm(x,axis=-1,keepdims=True),1e-8)

def features(name,images):
    model=models[name]
    key=model.get_inputs()[0].name
    vectors=[]
    for im in images:
        x=cv2.dnn.blobFromImage(im,swapRB=True)
        if name!='sface':
            x=(x-127.5)/127.5
        vectors.append(model.run(None,{key:x})[0].ravel())
    return norm(np.asarray(vectors))

def read(path,start,n):
    cap=cv2.VideoCapture(str(path))
    if start:
        cap.set(cv2.CAP_PROP_POS_FRAMES,start)
    images=[cap.read()[1] for _ in range(n)]
    cap.release()
    assert all(im is not None for im in images)
    return images

def clip_samples(folder):
    meta=json.loads((folder/'ready.json').read_text(encoding='utf8'))
    # Référence douze images avant la première requête, puis raccord toutes les trois images.
    original=read(Path('test/reel')/meta['clip'],meta['start']-12,21)
    probes=[0,3,6,9,*range(12,21)]
    found={j:detect(original[j]) for j in probes}
    tracks=[]
    for f in sorted(found[12],key=lambda v:-v[0][2]):
        path={12:f}
        for seq in ([9,6,3,0],range(13,21)):
            prev=f
            for j in seq:
                prev=match(prev[0],found[j])
                if prev is None:
                    break
                path[j]=prev
        if len(path)==len(probes) and all(iou(path[0][0],p[0][0])<.3 for p in tracks):
            tracks.append(path)
        if len(tracks)==3:
            break
    if not tracks:
        return []
    variants=[]
    for crf in (0,23,35):
        for style in (0,1):
            if crf:
                imgs=read(folder/f'{style}-{crf}.mp4',0,9)
            else:
                imgs=[cv2.imread(str(folder/f'{style}-{j}.png')) for j in range(9)]
            assert all(im.shape==original[0].shape for im in imgs)
            variants.append([[crop(imgs[j],p[12+j]) for j in range(9)] for p in tracks])
            del imgs
    samples=[]
    for i,p in enumerate(tracks):
        ref=crop(original[0],p[0])
        inputs=[[crop(original[12+j],p[12+j]) for j in range(9)]]+[v[i] for v in variants]
        samples.append([ref]+[im for video in inputs for im in video])
    return samples

def permutation_test(sim,method):
    # Test exploratoire incluant aussi les autres pistes du même extrait.
    # Une même permutation s'applique aux deux rendus et aux trois compressions.
    rng=np.random.default_rng(20261217)
    n=len(sim)
    idx=np.arange(n)
    permutations=np.stack([rng.permutation(n) for _ in range(5000)])
    for k in range(7):
        x=sim[:,k,:]
        # Rang relatif avec demi-point en cas d'égalité.
        ranks=((x[:,:,None]>x[:,None,:]).sum(2)+.5*((x[:,:,None]==x[:,None,:]).sum(2)-1))/(n-1)
        ranks_true=ranks[idx,idx]
        ranks_shuffled=ranks[idx,permutations].mean(1)
        if k and k%2==0:
            diff=ranks_true.mean()-previous
            p_diff=(1+(ranks_shuffled-previous_null>=diff).sum())/5001
        else:
            previous=ranks_true.mean()
            previous_null=ranks_shuffled
            p_diff=None
        allowed=(x>=.35)&(x==x.max(axis=1,keepdims=True))
        chance=allowed[idx,permutations].sum(1)
        hits=allowed[idx,idx].sum()
        print(method,k,'rang',round(ranks_true.mean(),4),
              'p_rang',round((1+(ranks_shuffled>=ranks_true.mean()).sum())/5001,4),
              'p_diff',None if p_diff is None else round(p_diff,4),
              'top35',hits,'attendu',round(chance.mean(),2),
              'p_top',round((1+(chance>=hits).sum())/5001,4),flush=True)


def report(data):
    for name in models:
        grouped=[(idx,z[name]) for idx,z in data]
        if len(set(i for i,_ in grouped))<2:
            continue
        ids=np.array([i for i,_ in grouped])
        vectors=np.stack([m for _,m in grouped])
        refs=vectors[:,0]
        seq=vectors[:,1:].reshape(len(ids),7,9,-1)
        for method in ('unique','moyenne','meilleure'):
            if method=='meilleure':
                sim=np.einsum('nvtd,md->nvtm',seq,refs,optimize=True).max(axis=2)
            else:
                q=seq[:,:,4] if method=='unique' else norm(seq.mean(axis=2))
                sim=q@refs.T
            if shuffle:
                permutation_test(sim,method)
                continue
            own=sim[np.arange(len(ids)),:,np.arange(len(ids))]
            other=np.where((ids[:,None]!=ids[None,:])[:,None,:],sim,-2)
            # Une correspondance doit franchir le seuil et battre les autres clips.
            top=own>other.max(axis=2)
            ok=top&(own>=.35)
            usable=ok[:,0]
            if audit and usable.any():
                # Rang relatif face aux autres clips. Même expérience, contrôles au même niveau de compression.
                valid=ids[:,None]!=ids[None,:]
                ranks=((other<own[:,:,None])*valid[:,None,:]).sum(2)/valid.sum(1)[:,None]
                print('rangs relatifs',method,np.round(ranks[usable].mean(0),3))
                print('score seul >=.35',method,(own[usable]>=.35).sum(0))
                print('avec redétection',method,(ok[usable]&np.array(redetected)[usable].any(axis=2)).sum(0))
                print('nb paires négatives par condition',valid[usable].sum())
                for threshold in (.4,.5):
                    print(method,threshold,(top[usable]&(own[usable]>=threshold)).sum(0))
            print(name,method,'clips',len(set(ids)),'pistes',len(ids),'témoins',int(usable.sum()),
                  'succès',ok[usable].sum(0).tolist(),'rang1',top[usable].sum(0).tolist(),
                  'max',np.round(own[usable].max(0).astype(float),3).tolist() if usable.any() else [],
                  'moy',np.round(own[usable].mean(0).astype(float),3).tolist() if usable.any() else [],
                  'imposteurs>=.35',(other[usable]>=.35).sum(axis=(0,2)).tolist(),flush=True)

data=[]
redetected=[]
for i in range(65):
    folder=base/'replay'/str(i)
    for _ in range(240):
        if (folder/'encoded').exists():
            break
        time.sleep(1)
    else:
        raise TimeoutError(folder)
    samples=clip_samples(folder)
    for sample in samples:
        if audit:
            redetected.append(np.array([any(iou(b,[16,12,80,98])>.25 for b,_ in detect(im))
                                        for im in sample[1:]]).reshape(7,9))
        data.append((i,{m:features(m,sample) for m in models}))
    print('clip',i,'pistes cumulées',len(data),flush=True)
    if i==64 or (not shuffle and i in (9,29,49)):
        report(data)
if audit:
    print('redétection par image',np.array(redetected).sum(axis=(0,2)))
    print('redétection par piste',np.array(redetected).any(axis=2).sum(axis=0))
