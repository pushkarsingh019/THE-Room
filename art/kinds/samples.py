# One shape in each of the materials in stuff.py, to look at them side by side: art/look.py builds "sample of=walnut".
from kinds.stuff import *  # noqa: F403

POT = [(0.0, 0.0035), (0.027, 0.0035), (0.030, 0.0), (0.034, 0.0), (0.036, 0.005), (0.043, 0.018), (0.047, 0.045), (0.0455, 0.080), (0.0462, 0.092), (0.0450, 0.0945), (0.0432, 0.093), (0.0425, 0.080), (0.0435, 0.045), (0.039, 0.020), (0.030, 0.011), (0.0, 0.009)]


def sample(turn=0, who=None, of="stoneware"):
    made = {
        "stoneware": lambda: stoneware("s"),
        "slate": lambda: stoneware("s", SLATE),
        "moss": lambda: stoneware("s", MOSS),
        "rust": lambda: stoneware("s", RUST),
        "worn-a": lambda: stoneware("s", who="a", inside=OAT),
        "worn-b": lambda: stoneware("s", who="b", inside=OAT),
        "terracotta": lambda: terracotta("t"),
        "walnut": walnut, "oak": oak, "brass": brass, "steel": steel, "dark": dark, "painted": painted,
        "cloth": lambda: cloth("c", coords="Object"),
    }[of]()
    if of in ("walnut", "oak", "painted", "cloth", "steel"):
        return [slab("block", rounded(0.13, 0.09, 0.008), 0, 0.06, made, 0.0025)]
    return [turned("pot", POT, made, 160, 0.0009, 3, 0.0015)]
