"""Turns the model that finds people in a camera picture into the kind of file the room can run.

    python cutout-model.py <longpipe>/medium/matting_landscape.onnx <to: src/client/lifelike/cut/model>

The model is Longpipe's "medium" matting model by Sam Bhattacharyya (MIT, the weights too): github.com/sb2702/longpipe. It comes
as ONNX for one size of picture. Here it becomes a TensorFlow.js graph that takes a picture of any size whose sides are
whole multiples of 64, with every step that belongs together (filter, offset, limit) in one, so that a graphics chip has
half as many things to do. What the model could remember from the picture before is left out: it was fed nothing but
zeros, and the room keeps the outline steady itself. (Needs onnx, onnxsim and numpy.)"""
import base64, json, os, sys
import numpy as np, onnx
from onnxsim import simplify
from onnx import numpy_helper as N

src, out = sys.argv[1:3]
graph = simplify(onnx.load(src))[0].graph
const = {i.name: N.to_array(i) for i in graph.initializer}
nodes, weights, made = [], [], {}   # what is written, its numbers, and for each name in the ONNX what it became
ZERO = "zero"                       # a plane that is nothing but zeros
rename = lambda s: s.strip("/").replace("/w/", "").replace("/", "_")
b64 = lambda s: base64.b64encode(s.encode()).decode()
ints = lambda v: {"list": {"i": [str(i) for i in v]}}
FLOAT, INT = {"type": "DT_FLOAT"}, {"type": "DT_INT32"}


def number(name, value, coarse=False):
    """Keep some numbers with the model. `coarse`: one byte each instead of two, for the large, forgiving ones."""
    v = np.asarray(value)
    entry = {"name": name, "shape": list(v.shape), "dtype": "int32" if v.dtype.kind == "i" else "float32"}
    if v.dtype.kind == "i": data = v.astype("<i4").tobytes()
    elif coarse:
        low, high = float(min(v.min(), 0)), float(max(v.max(), 0)); step = (high - low) / 255
        data = np.round((v - low) / step).astype(np.uint8).tobytes()
        entry["quantization"] = {"dtype": "uint8", "min": low, "scale": step, "original_dtype": "float32"}
    else:
        data = v.astype("<f2").tobytes(); entry["quantization"] = {"dtype": "float16", "original_dtype": "float32"}
    weights.append((entry, data))
    nodes.append({"name": name, "op": "Const", "attr": {"dtype": INT if v.dtype.kind == "i" else FLOAT, "value": {"tensor": {"dtype": "DT_INT32" if v.dtype.kind == "i" else "DT_FLOAT", "tensorShape": {"dim": [{"size": str(d)} for d in v.shape]}}}}})
    return name


def step(name, op, inputs, **attr):
    nodes.append({"name": name, "op": op, "input": inputs, "attr": {"T": FLOAT, **attr}})
    return name


def dead(t):
    """nothing but zeros, whatever its size"""
    return made.get(t) == ZERO or (t in const and const[t].ndim == 4 and not const[t].any())


uses = {}
for n in graph.node:
    for t in n.input: uses.setdefault(t, []).append(n)
convs = {}
picture = graph.input[0].name
made[picture] = "picture"
nodes.append({"name": "picture", "op": "Placeholder", "attr": {"dtype": FLOAT, "shape": {"shape": {"dim": [{"size": "-1"}] * 3 + [{"size": "3"}]}}}})

for n in graph.node:
    a = {x.name: onnx.helper.get_attribute_value(x) for x in n.attribute}
    i, o, op = list(n.input), n.output[0], n.op_type
    name = rename(o)
    if op == "Constant": const[o] = N.to_array(a["value"])
    elif op == "Conv":
        x, k, bias = made[i[0]], const[i[1]], const[i[2]]
        if isinstance(x, tuple): x, k = x[0], k[:, : x[1]]   # (the rest of what goes in is zeros)
        deep = a.get("group", 1) > 1
        k = k.transpose(2, 3, 0, 1) if deep else k.transpose(2, 3, 1, 0)
        s, p, size = a["strides"], a["pads"], k.shape[0]
        # "same" in TensorFlow's words puts what does not come out even at the end; anything else is said in full
        even = [(size - s[0]) // 2, size - s[0] - (size - s[0]) // 2]
        same = [p[0], p[2]] == even and [p[1], p[3]] == even
        convs[o] = step(name, "FusedDepthwiseConv2dNative" if deep else "_FusedConv2D",
            [x, number(name + "/k", k, coarse=k.size > 20000), number(name + "/b", bias)],
            strides=ints([1, *s, 1]), dilations=ints([1, 1, 1, 1]), data_format={"s": b64("NHWC")}, num_args={"i": "1"}, epsilon={"f": 0.0},
            padding={"s": b64("SAME" if same else "EXPLICIT")}, explicit_paddings={"list": {}} if same else ints([0, 0, p[0], p[2], p[1], p[3], 0, 0]),
            fused_ops={"list": {"s": [b64("BiasAdd")]}})
        made[o] = name
    elif op in ("Clip", "Relu"):
        if op == "Clip": assert (float(const[i[1]]), float(const[i[2]])) == (0, 6)
        assert i[0] in convs and len(uses[i[0]]) == 1
        nodes_by = next(m for m in nodes if m["name"] == convs[i[0]])
        nodes_by["attr"]["fused_ops"]["list"]["s"].append(b64("Relu6" if op == "Clip" else "Relu"))
        made[o] = made[i[0]]
    elif op == "Resize":
        assert a["mode"] == b"linear" and a["coordinate_transformation_mode"] == b"half_pixel"
        x = made[i[0]]
        if "two" not in made: made["two"] = number("two", np.array([2, 2], np.int32)); [number(k, np.array([v], np.int32)) for k, v in (("from", 1), ("to", 3), ("by", 1))]
        nodes.append({"name": name + "/shape", "op": "Shape", "input": [x], "attr": {"T": FLOAT, "out_type": INT}})
        nodes.append({"name": name + "/sides", "op": "StridedSlice", "input": [name + "/shape", "from", "to", "by"], "attr": {"T": INT, "Index": INT, **{m: {"i": "0"} for m in ("begin_mask", "end_mask", "ellipsis_mask", "new_axis_mask", "shrink_axis_mask")}}})
        nodes.append({"name": name + "/size", "op": "Mul", "input": [name + "/sides", "two"], "attr": {"T": INT}})
        made[o] = step(name, "ResizeBilinear", [x, name + "/size"], align_corners={"b": False}, half_pixel_centers={"b": True})
    elif op == "Concat":
        assert a["axis"] == 1
        if len(i) == 2 and dead(i[1]): made[o] = (made[i[0]], 1); continue
        if "last" not in made: made["last"] = number("last", np.array(3, np.int32))
        made[o] = step(name, "ConcatV2", [made[t] for t in i] + ["last"], N={"i": str(len(i))}, Tidx=INT)
    elif op == "Slice":
        lo, hi = int(const[i[1]][0]), min(int(const[i[2]][0]), 2); assert const[i[3]].tolist() == [1]
        made[o] = step(name, "Slice", [made[i[0]], number(name + "/from", np.array([0, 0, 0, lo], np.int32)), number(name + "/size", np.array([-1, -1, -1, hi - lo], np.int32))], Index=INT)
    elif op in ("Sigmoid", "Tanh"): made[o] = step(name, op, [made[i[0]]])
    elif op == "Mul" and (dead(i[0]) or dead(i[1])): made[o] = ZERO
    elif op == "Add" and dead(i[0]): made[o] = made[i[1]]
    elif op == "Sub" and dead(uses[o][0].input[1]): made[o] = ZERO
    elif op in ("Add", "Mul"): made[o] = step(name, "AddV2" if op == "Add" else "Mul", [made[t] for t in i])
    else: raise SystemExit(f"not expected: {op} {i} {a}")

# only what the outline needs, in order
end = made[graph.output[0].name]
by = {n["name"]: n for n in nodes}; need, todo = set(), [end]
while todo:
    t = todo.pop()
    if t not in need: need.add(t); todo += by[t].get("input", [])
nodes = [n for n in nodes if n["name"] in need]; weights = [w for w in weights if w[0]["name"] in need]
os.makedirs(out, exist_ok=True)
port = lambda n, c: {"name": n + ":0", "dtype": "DT_FLOAT", "tensorShape": {"dim": [{"size": "-1"}] * 3 + [{"size": c}]}}
json.dump({"format": "graph-model", "generatedBy": "art/cutout-model.py", "convertedBy": None,
    "signature": {"inputs": {"picture": port("picture", "3")}, "outputs": {"outline": port(end, "1")}},
    "modelTopology": {"node": nodes, "library": {}, "versions": {}},
    "weightsManifest": [{"paths": ["weights.bin"], "weights": [w[0] for w in weights]}]}, open(f"{out}/model.json", "w"), separators=(",", ":"))
data = b"".join(w[1] for w in weights); open(f"{out}/weights.bin", "wb").write(data)
print(len(nodes) - len(weights), "steps,", round(len(data) / 1e6, 2), "MB")
