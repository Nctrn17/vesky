import cv2 as cv, numpy as np, onnxruntime as rt, json
from pathlib import Path
import sys

root = Path(sys.argv[1])
cases = {}
cfg = rt.SessionOptions()
cfg.intra_op_num_threads = 2
cv.setNumThreads(1)
net = rt.InferenceSession(str(sys.argv[2]), cfg)
n = found = 0
for f in sorted((root / "labo-2026-11-21/cfn").glob("*.json")):
    clip = f.stem
    frames = cases[f.name] = {}
    v = cv.VideoCapture(str(root / "clips" / clip))
    j = -1
    while v.grab():
        j += 1
        if j % 5:
            continue
        boxes = frames[j] = []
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

        for i, stride in enumerate((8, 16, 32)):
            for idx in np.flatnonzero(out[i].ravel() >= 0.5):
                found += 1
                cy, cx = divmod(idx // 2, 640 // stride)
                l, t, r, b = out[i + 3][idx]
                x, y, x2, y2 = np.array([cx - l, cy - t, cx + r, cy + b]) * stride / k
                boxes.append([x, y, x2 - x, y2 - y, float(out[i][idx][0])])
    v.release()
    if len(cases) % 10 == 0:
        print(len(cases), flush=True)
print(n, found)
Path(sys.argv[3]).write_text(json.dumps(cases))
