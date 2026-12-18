"""Extraire localement les statistiques de la tête obj_8 de YuNet et tester les poids."""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import onnx
import onnxruntime as ort
from onnx import numpy_helper as nh

root, work = map(Path, sys.argv[1:3])
work.mkdir(exist_ok=True)
split = json.loads(Path('entrainement/reel-ab.json').read_text())
assert not set(split['A']) & set(split['B'])
entries = json.loads((root / 'reel.json').read_text(encoding='utf8'))
model = onnx.load('models/yunet.onnx')
params = {p.name: nh.to_array(p) for p in model.graph.initializer}
prefix = 'bbox_head.multi_level_obj.0.'
name = prefix + 'conv1.weight'
w0 = params[name].flatten()
kernel = params[prefix + 'conv2.weight'].reshape(3, 3)
node = next(n for n in model.graph.node if name in n.input)
feat = node.input[0]
model.graph.output.append(onnx.helper.make_tensor_value_info(feat, onnx.TensorProto.FLOAT, [1,64,None,None]))
opts = ort.SessionOptions()
opts.intra_op_num_threads = 4
session = ort.InferenceSession(model.SerializeToString(), opts, providers=['CPUExecutionProvider'])
lut = np.floor(np.sqrt(np.arange(256)/255)*255).astype('uint8')


def anchors(image, side):
    h,w = image.shape[:2]
    scale = min(1, side/max(h,w))
    im = cv2.resize(image, None, fx=scale, fy=scale) if scale < 1 else image
    dark = im.mean() < 40
    im = cv2.copyMakeBorder(im,0,-im.shape[0]%32,0,-im.shape[1]%32,cv2.BORDER_CONSTANT)
    for pic in ([im,cv2.LUT(im,lut)] if dark else [im]):
        out = session.run(None, {'input':pic.transpose(2,0,1)[None].astype('f')})
        out = dict(zip([x.name for x in session.get_outputs()],out))
        for st in (8,16,32):
            cls,obj,box = [out[k+'_'+str(st)][0] for k in ('cls','obj','bbox')]
            score = np.sqrt(cls[:,0]*obj[:,0])
            ids = np.flatnonzero(score >= .06)
            if not len(ids):
                continue
            y,x = np.divmod(ids,im.shape[1]//st)
            wh = np.exp(box[ids,2:])*st/scale
            xy = (np.c_[x,y]+box[ids,:2])*st/scale-wh/2
            # Dérivée exacte du logit par rapport aux 64 poids de conv1.
            features = np.zeros((len(ids),64),'f')
            if st == 8:
                f = np.pad(out[feat][0],((0,0),(1,1),(1,1)))
                for a,b in np.ndindex(3,3):
                    features += f[:,y+a,x+b].T*kernel[a,b]
            yield np.c_[xy,wh,cls[ids],obj[ids],features,score[ids],np.full(len(ids),st)]


def mine():
    groups = [[],[],[]]
    for e in entries:
        if e['clip'] not in split['A']:
            continue
        assert e['checked']
        gt = np.array(e['faces']).reshape(len(e['faces']),-1)[:,:4] if e['faces'] else np.empty((0,4))
        im = cv2.imread(str(root/'images'/e['image']))
        assert im.shape[:2] == (e['H'],e['W'])
        for side in (1280,1920):
            if side == 1280 and max(im.shape[:2]) <= 1280:
                continue
            for batch in anchors(im,side):
                if batch[0,-1] != 8:
                    continue
                for r in batch:
                    x,y,w,h = r[:4]
                    if w > .06*min(im.shape[:2]):
                        continue
                    d = np.abs(gt[:,:2]+gt[:,2:]/2-[x+w/2,y+h/2])/(gt[:,2:]+[w,h])
                    dist = d.max(1).min(initial=99.)
                    if dist < .22:
                        groups[0 if r[-2] < .35 else 1].append(r[6:70])
                    elif dist > .8 and r[-2] >= .2 and x>=0 and y>=0 and x+w<=e['W'] and y+h<=e['H']:
                        groups[2].append(r[6:70])
    print('positifs faibles, forts, négatifs présumés', list(map(len,groups)))
    assert min(map(len,groups)) >= 64
    # Aucune image, coordonnée ou observation individuelle dans le fichier distant.
    mats = [np.c_[g,np.ones(len(g))] for g in groups]
    np.save(work/'moments.npy',np.stack([m.T@m/len(m) for m in mats]))


if __name__ == '__main__' and sys.argv[3] == 'mine':
    mine()


def cache(side, group):
    for clip in split[group]:
        file = work/f'{side}-{clip}.npz'
        if file.exists():
            continue
        cap = cv2.VideoCapture(str(root/'clips'/clip))
        frames = {}
        i = 0
        while cap.grab():
            if i%2 == 0:
                ok,im = cap.retrieve()
                assert ok
                batches = list(anchors(im,side))
                frames[str(i)] = np.concatenate(batches).astype('f') if batches else np.empty((0,72),'f')
            i += 1
        cap.release()
        assert i > 0
        np.savez(file,**frames)
        print(clip[:12],i)


if __name__ == '__main__' and sys.argv[3] == 'cache':
    cache(int(sys.argv[4]),sys.argv[5])


def decode(rows, delta):
    if not len(rows):
        return []
    obj = rows[:,5]
    z = np.einsum('ij,j->i', rows[:,6:70],delta)
    score = np.sqrt(rows[:,4]*obj/(obj+(1-obj)*np.exp(-z)))
    ids = cv2.dnn.NMSBoxes(rows[:,:4].tolist(),score.tolist(),.14999999,.3)
    return [[*rows[i,:4].astype(float),float(score[i])] for i in ids]


def export(side, group, variants):
    results = np.load(work/'deltas.npz')
    for v in variants:
        delta = np.zeros(64,'f') if v < 0 else results['weights'][v].astype('f')
        if v >= 0:
            print(v,results['configs'][v],np.linalg.norm(delta)/np.linalg.norm(w0))
            net = onnx.load('models/yunet.onnx')
            weight = next(p for p in net.graph.initializer if p.name == name)
            weight.CopyFrom(nh.from_array((w0+delta).reshape(weight.dims),name))
            onnx.checker.check_model(net)
            onnx.save(net,work/f'yu{v}.onnx')
        data = {}
        for clip in split[group]:
            with np.load(work/f'{side}-{clip}.npz') as cache_file:
                data[clip] = {i:decode(cache_file[i],delta) for i in cache_file.files}
        (work/f'{side}-{group}-{v}.json').write_text(json.dumps(data))


if __name__ == '__main__' and sys.argv[3] == 'export':
    export(int(sys.argv[4]),sys.argv[5],list(map(int,sys.argv[6:])))


def verify(v):
    # Contrôle indépendant du rejeu linéaire par inférence du fichier exporté.
    dst = ort.InferenceSession(str(work/f'yu{v}.onnx'),opts,providers=['CPUExecutionProvider'])
    delta = np.load(work/'deltas.npz')['weights'][v].astype('f')
    worst = 0
    count = 0
    for e in entries:
        if e['checked'] or e['frame'] != 30:
            continue
        im = cv2.imread(str(root/'images'/e['image']))
        for side in (1280,1920):
            h,w = im.shape[:2]
            s = min(1,side/max(h,w))
            pic = cv2.resize(im,None,fx=s,fy=s) if s < 1 else im
            pic = cv2.copyMakeBorder(pic,0,-pic.shape[0]%32,0,-pic.shape[1]%32,cv2.BORDER_CONSTANT)
            x = {'input':pic.transpose(2,0,1)[None].astype('f')}
            base,f = session.run(['obj_8',feat],x)
            actual = dst.run(['obj_8'],x)[0].ravel()
            change = cv2.filter2D(np.einsum('ijk,i->jk',f[0],delta),-1,kernel,
                                  borderType=cv2.BORDER_CONSTANT).ravel()
            obj = base.ravel()
            pred = obj/(obj+(1-obj)*np.exp(-change))
            worst = max(worst,float(np.max(np.abs(actual-pred))))
            count += 1
    print(count,worst)
    assert count and worst < .0001


if __name__ == '__main__' and sys.argv[3] == 'verify':
    verify(int(sys.argv[4]))
