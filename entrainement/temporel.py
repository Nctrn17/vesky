"""Calibrer uniquement sur A. Les deux tailles d'un extrait restent ensemble."""
import json
import sys
import numpy as np
from sklearn.linear_model import LogisticRegression

clips = json.load(open(sys.argv[1], encoding='utf8'))
for clip in clips:
    rows = clip.pop('tracks')
    for key in ('features','away','hit','impact','current','area'):
        clip[key] = np.array([r[key] for r in rows])
train = [c for c in clips if c['group']=='A']
assert len(train)==34
assert not {c['clip'] for c in train} & {c['clip'] for c in clips if c['group']!='A'}


def fit(samples):
    x = np.concatenate([c['features'] for c in samples])
    y = np.concatenate([c['away'] for c in samples])
    # Pondération égale des extraits même en présence d'une foule.
    w = np.concatenate([np.full(len(c['away']),100/len(c['away'])) for c in samples])
    model = LogisticRegression(C=2,max_iter=500).fit(x,y,sample_weight=w)
    return np.round(model.coef_[0],4), round(float(model.intercept_[0]),4)


def measure(samples, weights, mode):
    away = first = hit = auto = conflicts = 0
    area = 0
    for c in samples:
        coef,bias = weights
        z = c['features']@coef+bias
        score = c[mode]
        top = np.argsort(-score,kind='stable')[:5]
        away += c['away'][top].sum()
        first += int(c['away'][top[0]])
        hit += c['hit'][top].sum()
        area += c['area'][top][c['away'][top]].sum()
        auto += (z>3).sum()
        conflicts += ((z>3)&~c['away']).sum()
    return first,away,hit,round(100*area/len(samples),4),auto,conflicts


weights = fit(train)
print('poids',weights)
print('groupe taille classement premier top5 annotations surface-brute retraits conflits')
for group in ('A','B','jour'):
    for size in (1920,1280):
        batch = [c for c in clips if c['group']==group and c['size']==size]
        for mode in ('impact','current'):
            print(group,size,mode,*measure(batch,weights,mode))
