"""Contrôle facultatif des pixels libérés. Reçoit les rectangles de maintien-reel.mjs."""

import json
import sys
import cv2 as cv
import numpy as np
import onnxruntime as rt
from pathlib import Path

root = Path(sys.argv[1])
cases = json.load(sys.stdin)
cfg = rt.SessionOptions()
cfg.intra_op_num_threads = 2
cv.setNumThreads(1)
net = rt.InferenceSession(sys.argv[2], cfg)
n = loss = found = 0


def area(data):
    return max(w * h for f, a in data.values() for x, y, w, h in f)


for clip, frames in sorted(cases.items(), key=lambda z: -area(z[1])):
    v = cv.VideoCapture(str(root / "clips" / clip))
    for j in range(max(map(int, frames)) + 1):
        assert v.grab()
        if str(j) not in frames:
            continue
        ok, img = v.retrieve()
        assert ok
        h, w = img.shape[:2]
        k = 640 / max(w, h)
        frame = np.zeros((640, 640, 3), np.uint8)
        frame[: round(h * k), : round(w * k)] = cv.resize(
            img, (round(w * k), round(h * k))
        )
        inp = cv.dnn.blobFromImage(
            frame, 1 / 128, (640, 640), (127.5,) * 3, swapRB=True
        )
        out = net.run(None, {"input.1": inp})
        n += 1
        freed, kept = frames[str(j)]
        diff = np.zeros((h, w), np.uint8)
        for boxes, value in ((freed, 1), (kept, 0)):
            for x, y, bw, bh in boxes:
                diff[max(0, y) : max(0, y + bh), max(0, x) : max(0, x + bw)] = value
        worst = 0
        for i, stride in enumerate((8, 16, 32)):
            for idx in np.flatnonzero(out[i].ravel() >= 0.5):
                found += 1
                cy, cx = divmod(idx // 2, 640 // stride)
                l, t, r, b = out[i + 3][idx]
                x, y, x2, y2 = np.array([cx - l, cy - t, cx + r, cy + b]) * stride / k
                pixels = diff[
                    max(0, int(y)) : max(0, int(np.ceil(y2))),
                    max(0, int(x)) : max(0, int(np.ceil(x2))),
                ].sum()
                if pixels and out[i][idx][0] > worst:
                    worst = float(out[i][idx][0])
        if worst:
            loss += 1
            print(clip, j, round(worst, 3), int(diff.sum()), flush=True)
    v.release()
print(n, found, loss)
if loss:
    sys.exit(1)
