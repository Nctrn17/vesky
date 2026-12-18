"""Supprimer uniquement les branches des points de repère de YuNet."""

import argparse
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as rt


def prune(src, dst):
    if src.resolve() == dst.resolve():
        raise ValueError("Conserver le modèle complet pour le réentraînement")
    model = onnx.load(src)
    keep = [o for o in model.graph.output if not o.name.startswith("kps_")]
    outputs = [o.name for o in keep]
    assert set(outputs) == {
        f"{kind}_{s}" for kind in ("bbox", "cls", "obj") for s in (8, 16, 32)
    }
    assert len(model.graph.output) == 12
    needed = set(outputs)
    nodes = []
    for node in reversed(model.graph.node):
        if needed.intersection(node.output):
            nodes.append(node)
            needed.update(node.input)
    for field, items in (
        (model.graph.node, nodes[::-1]),
        (model.graph.output, keep),
        (
            model.graph.initializer,
            [v for v in model.graph.initializer if v.name in needed],
        ),
        (
            model.graph.value_info,
            [v for v in model.graph.value_info if v.name in needed],
        ),
    ):
        del field[:]
        field.extend(items)
    onnx.checker.check_model(model)
    config = rt.SessionOptions()
    config.intra_op_num_threads = 2
    before = rt.InferenceSession(str(src), config, providers=["CPUExecutionProvider"])
    after = rt.InferenceSession(
        model.SerializeToString(), config, providers=["CPUExecutionProvider"]
    )
    rng = np.random.default_rng(16)
    for h, w in ((320, 320), (384, 640), (1280, 720 + 16), (1088, 1920)):
        rgb = rng.integers(0, 256, (1, 3, h, w), dtype=np.uint8).astype(np.float32)
        a = before.run(outputs, {"input": rgb})
        b = after.run(outputs, {"input": rgb})
        for x, y in zip(a, b, strict=True):
            np.testing.assert_array_equal(x, y)
    onnx.save(model, dst)
    print(src.stat().st_size, dst.stat().st_size, len(nodes), "noeuds")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("src", type=Path)
    cli.add_argument("dst", type=Path)
    args = cli.parse_args()
    prune(args.src, args.dst)
