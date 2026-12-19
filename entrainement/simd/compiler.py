"""Compile les deux graphes précis de Vesky en appels aux noyaux SIMD du banc.
Depuis la racine : python entrainement/simd/compiler.py
Le réseau utilise un espace de travail partagé. Une unité vaut H*W/1024 flottants.
Les plans internes sont HWC. Aucun arrondi des poids en demi-précision.
"""

from hashlib import sha256
import numpy as np, onnx, json
from onnx.numpy_helper import to_array
from pathlib import Path

out = Path("test/rendu")
out.mkdir(exist_ok=True, parents=True)
code = Path(__file__).with_name("kernels.c").read_text(encoding="utf-8")
hashes = {
    "centerface": "a55914d0f3472fa07baa66f09b4056301e5f771ffa6717faf2322707965fefc1",
    "yunet": "4a0da034d093c489f9b4dcc6e42b87278497bb0c0c545b8ba61aa901caa505b4",
}
weights = bytearray()
meta = {}


def pack(x):
    p = len(weights) // 4
    weights.extend(x.astype("<f4").tobytes())
    return f"(w+{p})"


for model in ["centerface", "yunet"]:
    # Les règles de fusion et les tailles de tuiles supposent exactement ces fichiers.
    if (
        sha256(Path("models/" + model + ".onnx").read_bytes()).hexdigest()
        != hashes[model]
    ):
        raise ValueError(
            f"{model} a changé. Vérifier les opérateurs et les formes avant de recompiler."
        )
    g = onnx.load("models/" + model + ".onnx").graph
    params = {x.name: to_array(x) for x in g.initializer}
    nodes = list(g.node)
    targets = [x.name for x in g.output if x.name != "540"]
    last = {a: i for i, n in enumerate(nodes) for a in n.input}
    last.update({a: 999 for a in targets})
    # Ces opérations partagent le tampon de leur entrée. Prolonger sa durée de vie.
    for n in reversed(nodes):
        if n.op_type in ["Relu", "Reshape", "Transpose", "Sigmoid"]:
            last[n.input[0]] = max(last[n.input[0]], last[n.output[0]])
    slots = {}
    peak = 0

    # Premier intervalle libre, sans écraser une branche résiduelle encore utilisée.
    def alloc(key, c, s):
        global peak
        size = 1024 * c // (s * s)
        pos = 0
        for start, end in sorted(
            (p, p + 1024 * k // (r * r))
            for name, (p, k, r) in slots.items()
            if last.get(name, i) >= i
        ):
            if pos + size <= start:
                break
            pos = max(pos, end)
        slots[key] = pos, c, s
        peak = max(peak, pos + size)
        return f"(x+{pos}*q)"

    i = 0
    alloc(g.input[0].name, 3, 1)
    code += f"\nvoid {model}(float*w,float*x,int H,int W){{int q=H*W/1024;\n"
    for i, node in enumerate(nodes):
        op = node.op_type
        a = node.input
        z = node.output[0]
        if op in ["Shape", "Constant", "Gather", "Unsqueeze", "Concat"] or z == "540":
            continue
        pos, c, s = slots[a[0]]
        X = f"(x+{pos}*q)"
        if op in ["Relu", "Transpose", "Reshape", "Sigmoid"]:
            slots[z] = slots[a[0]]
            continue
        rel = int(nodes[i + 1].op_type == "Relu")
        n = f"{1024//s**2}*q"
        hw = f"H/{s},W/{s}"
        # Les convolutions 1×1 et les colonnes 3×3 utilisent le même produit matriciel.
        if op in ["Conv", "ConvTranspose"]:
            f = params[a[1]]
            if op == "ConvTranspose":
                d = f.shape[1]
                mat = f.transpose(0, 2, 3, 1).reshape(c, 4 * d)
                tmp = alloc("tmp", 4 * d, s)
                Y = alloc(z, d, s // 2)
                code += f"point({X},{tmp},{pack(mat.reshape(c,-1,8).transpose(1,0,2))},{pack(np.zeros(4*d))},{n},{c},{4*d},0);resize({tmp},{Y},{hw},{d},1);\n"
                continue
            d, k, h, _ = f.shape
            stride = next(
                list(attr.ints)[0] for attr in node.attribute if attr.name == "strides"
            )
            b = pack(params[a[2]])
            if h == 3 and k == 1:
                assert c == d
                code += f"depth({X},{alloc(z,d,s*stride)},{pack(f.reshape(d,9).T)},{b},{hw},{d},{stride},{rel});\n"
            else:
                if h == 3:
                    tmp = alloc("tmp", c * 9, s * stride)
                    code += f"patch({X},{tmp},{hw},{c},{stride});\n"
                    X = tmp
                mat = f.reshape(d, -1).T
                if d % 8 == 0:
                    mat = mat.reshape(c * h * h, -1, 8).transpose(1, 0, 2)
                code += f"point({X},{alloc(z,d,s*stride)},{pack(mat)},{b},{1024//(s*stride)**2}*q,{c*h*h},{d},{rel});\n"
        elif op == "Add":
            code += f"add({X},x+{slots[a[1]][0]}*q,{alloc(z,c,s)},{n}*{c});\n"
        elif op == "MaxPool":
            code += f"pool({X},{alloc(z,c,s*2)},{hw},{c});\n"
        elif op == "Resize":
            code += f"resize({X},{alloc(z,c,s//2)},{hw},{c},0);\n"
        elif op == "BatchNormalization":
            scale, bias, m, v = [params[k] for k in a[1:]]
            scale = scale / np.sqrt(
                v + next(attr.f for attr in node.attribute if attr.name == "epsilon")
            )
            code += f"bn({X},{alloc(z,c,s)},{pack(scale)},{pack(bias-m*scale)},{n}*{c},{c},{rel});\n"
        else:
            raise ValueError(op)
    code += "}\n"
    meta[model] = dict(peak=peak, outputs={t: slots[t] for t in targets})
(out / "net.c").write_text(code, encoding="utf-8")
(out / "net.bin").write_bytes(weights)
(out / "net.json").write_text(json.dumps(meta))
print(meta)
