"""Step 2: build the pours. 8 pills of the labelled medicine + 1 wrong pill, or 9 right ones. No AI.

Usage: python -I 3-build-pours.py <products.json> <photos.json> <cut dir> <out dir> <key.json> [seed]
Every pill, right or wrong, goes through the same steps: random side, random turn, true size from FDA, same light, same
shadow, same blur, same noise. The seed decides everything, so the same inputs always give the same pours.
"""
import hashlib, json, math, os, sys
from concurrent.futures import ProcessPoolExecutor
import cv2
import numpy as np

SEED = 20261225
W, H = 3024, 2268          # a 4:3 phone photo
PX_PER_MM = 18.0           # so 168 x 126 mm of towel fits, as from about 20 cm above
GAP_MM, EDGE_MM = 4.0, 9.0 # pills never touch each other or the edge
PILLS = 9


def towel(rng):
    """A dark, plain cloth: a base color, slow light changes and a fine woven grain."""
    base = np.array([54, 49, 47], np.float32) * rng.uniform(0.85, 1.12)
    slow = cv2.resize(rng.normal(0, 1, (5, 7)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC) * 2.0
    grain = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 2.2) * 9
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    weave = 1.2 * np.sin(x * 2 * math.pi / 13 + rng.uniform(0, 6)) * np.sin(y * 2 * math.pi / 13 + rng.uniform(0, 6))
    return base + (slow + grain + weave)[..., None]


def turned(cut, info, size_mm, angle):
    """Scale to the pill's true length, then turn. Returns premultiplied color and alpha."""
    f = size_mm * PX_PER_MM / info["longPx"]
    h, w = cut.shape[:2]
    c, s = math.cos(math.radians(angle)) * f, math.sin(math.radians(angle)) * f
    side = int(math.ceil(math.hypot(w, h) * f)) + 6
    m = np.array([[c, s, side / 2 - c * w / 2 - s * h / 2], [-s, c, side / 2 + s * w / 2 - c * h / 2]])
    if f < 1:
        cut = cv2.GaussianBlur(cut, (0, 0), 0.45 / f)
    return cv2.warpAffine(cut, m, (side, side), flags=cv2.INTER_LINEAR, borderValue=0)


def place(rng, radii):
    """Random spots, far enough apart whatever way each pill is turned."""
    for _ in range(2000):
        spots = []
        for r in radii:
            for _ in range(200):
                e = EDGE_MM * PX_PER_MM + r
                x, y = rng.uniform(e, W - e), rng.uniform(e, H - e)
                if all(math.hypot(x - a, y - b) > r + q + GAP_MM * PX_PER_MM for a, b, q in spots):
                    spots.append((x, y, r))
                    break
            else:
                break
        if len(spots) == len(radii):
            return spots
    raise RuntimeError("no room")


def build(job):
    n, pour, photos, cut_dir, out_dir, seed = job
    rng = np.random.default_rng([seed, n])
    pills = [("right", pour["label"])] * (PILLS if pour["kind"] == "none" else PILLS - 1)
    if "wrong" in pour:
        pills = pills + [("wrong", pour["wrong"])]
    pills = [pills[i] for i in rng.permutation(PILLS)]
    chosen = []
    for role, product in pills:
        side = int(rng.integers(2))
        info = photos[product["photos"][side]]
        cut = cv2.imread(os.path.join(cut_dir, info["file"]), cv2.IMREAD_UNCHANGED).astype(np.float32)
        cut[..., :3] *= cut[..., 3:] / 255
        angle = float(rng.uniform(0, 360))
        chosen.append((role, product, side, angle, turned(cut, info, product["sizeMm"], angle)))
    radii = [c[1]["sizeMm"] * PX_PER_MM / 2 for c in chosen]
    order = sorted(range(PILLS), key=lambda i: -radii[i])
    spots = dict(zip(order, place(rng, [radii[i] for i in order])))
    photo = towel(rng)
    shade = np.zeros((H, W), np.float32)
    boxes = []
    for i, (role, product, side, angle, im) in enumerate(chosen):
        x, y = spots[i][0] - im.shape[1] / 2, spots[i][1] - im.shape[0] / 2
        boxes.append((int(round(x)), int(round(y))))
    for dx, dy, soft, strength in ((3, 5, 5, 0.55), (10, 16, 16, 0.35)):
        layer = np.zeros((H, W), np.float32)
        for (x, y), c in zip(boxes, chosen):
            a = c[4][..., 3] / 255
            layer[y + dy:y + dy + a.shape[0], x + dx:x + dx + a.shape[1]] = np.maximum(layer[y + dy:y + dy + a.shape[0], x + dx:x + dx + a.shape[1]], a)
        shade = np.maximum(shade, cv2.GaussianBlur(layer, (0, 0), soft) * strength)
    photo *= 1 - shade[..., None]
    key = []
    for (x, y), (role, product, side, angle, im) in zip(boxes, chosen):
        a = im[..., 3:] / 255
        spot = photo[y:y + im.shape[0], x:x + im.shape[1]]
        spot[:] = spot * (1 - a) + im[..., :3]
        by, bx = np.nonzero(im[..., 3] > 127)
        key.append({"role": role, "ndc": product["ndc"], "side": side, "turn": round(angle, 1),
                    "box": [int(x + bx.min()), int(y + by.min()), int(np.ptp(bx) + 1), int(np.ptp(by) + 1)]})
    gx, gy = np.meshgrid(np.linspace(-1, 1, W, dtype=np.float32), np.linspace(-1, 1, H, dtype=np.float32))
    way = rng.uniform(0, 2 * math.pi)
    photo *= (1 + 0.05 * (gx * math.cos(way) + gy * math.sin(way)))[..., None]
    photo = cv2.GaussianBlur(photo, (0, 0), 0.6) + rng.normal(0, 1.6, (H, W, 1)).astype(np.float32) + rng.normal(0, 0.8, (H, W, 3)).astype(np.float32)
    _, data = cv2.imencode(".jpg", photo.clip(0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
    data = data.tobytes()
    open(os.path.join(out_dir, pour["id"] + ".jpg"), "wb").write(data)
    return {"id": pour["id"], "kind": pour["kind"], "labelNdc": pour["label"]["ndc"], "labelName": pour["label"]["title"],
            "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data), "pills": key}


if __name__ == "__main__":
    products_file, photos_file, cut_dir, out_dir, key_file = sys.argv[1:6]
    seed = int(sys.argv[6]) if len(sys.argv) > 6 else SEED
    os.makedirs(out_dir, exist_ok=True)
    photos = {p["url"]: p for p in json.load(open(photos_file))["photos"]}
    pours = json.load(open(products_file))["pours"]
    with ProcessPoolExecutor(3) as pool:
        rows = list(pool.map(build, [(i, p, photos, cut_dir, out_dir, seed) for i, p in enumerate(pours)]))
    json.dump({"seed": seed, "width": W, "height": H, "pxPerMm": PX_PER_MM, "pours": rows}, open(key_file, "w"), indent=1)
    print(len(rows), "pours,", max(r["bytes"] for r in rows) // 1000, "KB at most")
