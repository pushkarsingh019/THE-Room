# Fetches the scans the room is made from: everything in art/scans.txt, from polyhaven.com (all CC0).
#   python3 art/fetch.py [<assets folder>] [names…]        what is there already is left alone
# A model comes as glTF with its pictures; a surface as Diffuse, Rough, nor_gl and Displacement. The number after a name
# is how fine its pictures are.
import concurrent.futures as cf
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/.cache/room-art/assets3d")
ONLY = set(sys.argv[2:])


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "room-art/1.0"}), timeout=120).read()


def save(url, path, size=None):
    if os.path.exists(path) and (size is None or os.path.getsize(path) == size):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    with open(path + ".part", "wb") as f:
        f.write(data)
    os.replace(path + ".part", path)


def one(name, fine):
    d = json.loads(get(f"https://api.polyhaven.com/files/{name}"))
    if json.loads(get(f"https://api.polyhaven.com/info/{name}"))["type"] == 2:
        res = fine if fine in d["gltf"] else max(d["gltf"], key=lambda k: int(k[:-1]))
        g = d["gltf"][res]["gltf"]
        for rel, f in g["include"].items():
            save(f["url"], os.path.join(OUT, name, rel), f["size"])
        save(g["url"], os.path.join(OUT, name, name + ".gltf"), g["size"])
    else:
        for kind in ("Diffuse", "Rough", "nor_gl", "Displacement"):
            if kind not in d:
                continue
            res = fine if fine in d[kind] else max(d[kind], key=lambda k: int(k[:-1]))
            f = d[kind][res]["jpg"]
            save(f["url"], os.path.join(OUT, name, kind + ".jpg"), f["size"])
    return name


todo = []
for line in open(os.path.join(HERE, "scans.txt")):
    line = line.split("#")[0].split()
    if line and (not ONLY or line[0] in ONLY):
        todo.append((line[0], line[1] if len(line) > 1 else "2k"))
with cf.ThreadPoolExecutor(6) as pool:
    jobs = {pool.submit(one, *t): t[0] for t in todo}
    for j in cf.as_completed(jobs):
        try:
            print("have", j.result(), flush=True)
        except Exception as e:  # say which, and get on with the others
            print("FAILED", jobs[j], repr(e), flush=True)
