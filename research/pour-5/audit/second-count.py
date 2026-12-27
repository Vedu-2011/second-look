"""A second count of pour test 4, written without the scorer's code. Reads saved answers only, $0.
Usage: python3 -I research/pour-5/audit/second-count.py"""
import collections, glob, json, os
R = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
KEY = json.load(open(f"{R}/key.json")); W, H = KEY["width"], KEY["height"]
SAY = {"mismatch": "red", "match": "fine", "looksLike": "fine"}

def nearest(points, box, reach):
    """The answer whose middle is closest to the pill's middle, if it lies within `reach` of the pill's longer side."""
    x, y, w, h = box
    best = min(points, key=lambda p: (p[0] - x - w / 2) ** 2 + (p[1] - y - h / 2) ** 2, default=None)
    if best is None or ((best[0] - x - w / 2) ** 2 + (best[1] - y - h / 2) ** 2) ** 0.5 > reach * max(w, h): return "never read"
    return best[2]

pills, whole = collections.Counter(), collections.Counter()
for pour in KEY["pours"]:
    app = json.load(open(f"{R}/answers/app/{pour['id']}.json")); plain = json.load(open(f"{R}/answers/plain/{pour['id']}.json"))
    a = [((p["box"]["x"] + p["box"]["width"] / 2) * W, (p["box"]["y"] + p["box"]["height"] / 2) * H, SAY.get(p["state"], "can't tell")) for p in app["pills"]]
    b = [(p["x"] * W, p["y"] * H, p["answer"]) for p in plain["answer"]["pills"]]
    for pill in pour["pills"]:
        pills["app", pill["role"], nearest(a, pill["box"], 0.6)] += 1
        pills["plain AI", pill["role"], nearest(b, pill["box"], 1.0)] += 1
    whole["has a wrong pill" if any(p["role"] != "right" for p in pour["pills"]) else "all right", app["decision"]] += 1
for k, n in sorted(pills.items()) + sorted(whole.items()): print(*k, n, sep=" | ")

full = collections.defaultdict(float)
for f in sorted(glob.glob(f"{R}/answers/spend-app-*.jsonl")):
    for r in map(json.loads, open(f)):
        if "usd" in r: full[r["pour"]] += ((r["input"] + r["cacheWrite"] + r["cacheRead"]) * 2 + r["output"] * 10) / 1e6
v = sorted(full.values()); print(f"app cost per pour if nothing were cached: middle ${(v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2:.3f}, 95% ${v[int(0.95 * (len(v) - 1) + 0.5)]:.3f}")
