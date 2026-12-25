"""Step 1b: download the picked NIH photos, keep a hash of each original, and save a loose crop around the pill.

Usage: python -I 2-get-photos.py <products.json> <crop dir>
Needs opencv-python-headless and numpy. No AI. Resumable; the 4 MB originals are never kept on disk.
"""
import hashlib, json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np

cv2.setNumThreads(1)
products_file, out_dir = sys.argv[1:3]
FULL = (3312, 4416)       # Canon PowerShot G10
PILL_PX = 640             # the pill's long side in the saved crop
SMALL = 4                 # the pill is looked for at a quarter of full size


def background(small):
    """A smooth surface through the metal tray around the pill, refitted without what does not belong to it."""
    full = small.shape[1::-1]
    small = cv2.resize(small, None, fx=1 / 6, fy=1 / 6, interpolation=cv2.INTER_AREA)
    h, w = small.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    x, y = x / w * 2 - 1, y / h * 2 - 1
    terms = np.stack([x**i * y**j for i in range(4) for j in range(4 - i)], -1).reshape(h * w, -1)
    lab = small.reshape(h * w, 3)
    keep = np.ones(h * w, bool)
    keep[(np.abs(x.ravel() + 0.02) < 0.32) & (np.abs(y.ravel()) < 0.36)] = False
    for _ in range(4):
        coef, *_ = np.linalg.lstsq(terms[keep], lab[keep], rcond=None)
        fit = terms @ coef
        off = np.linalg.norm(lab - fit, axis=1)
        keep = off < max(4.0, 2.5 * np.median(off[keep]))
    return cv2.resize(fit.reshape(h, w, 3).astype(np.float32), full, interpolation=cv2.INTER_CUBIC)


def pill_box(small):
    """Where something that is not tray sits, nearest the middle. A rough box only: step 1c finds the edge."""
    diff = small - background(small)
    seed = (diff[..., 0] > 7) | (np.linalg.norm(diff[..., 1:], axis=2) > 9) | (diff[..., 0] < -38)
    seed = cv2.morphologyEx(seed.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5)))
    seed = cv2.morphologyEx(seed, cv2.MORPH_CLOSE, np.ones((15, 15)))
    h, w = seed.shape
    n, _, stats, mid = cv2.connectedComponentsWithStats(seed)
    if n < 2:
        raise ValueError("no pill found")
    score = stats[1:, cv2.CC_STAT_AREA] / (1 + (np.linalg.norm(mid[1:] - np.array([w / 2, h / 2]), axis=1) / 120) ** 2)
    return stats[1 + int(np.argmax(score)), :4].tolist()


def crop(image):
    if image.shape[:2] != FULL:
        raise ValueError(f"unexpected size {image.shape}")
    k = SMALL
    small = cv2.resize(image, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    small = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_BGR2LAB), (0, 0), 1.2)
    h, w = small.shape[:2]
    x, y, bw, bh = pill_box(small)
    pad = int(0.3 * max(bw, bh)) + 8
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(w, x + bw + pad), min(h, y + bh + pad)
    f = min(1.0, PILL_PX / (max(bw, bh) * k))
    out = cv2.resize(image[y0 * k:y1 * k, x0 * k:x1 * k], None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    s = k * f
    return out, [(x - x0) * s, (y - y0) * s, (x + bw - x0) * s, (y + bh - y0) * s]


def download(url):
    for attempt in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "pill-photo-test/1.0"}), timeout=60).read()
        except OSError:
            if attempt == 2:
                raise


def one(url):
    file = os.path.join(out_dir, hashlib.sha256(url.encode()).hexdigest()[:16])
    if os.path.exists(file + ".json"):
        return 0
    data = download(url)
    out, box = crop(cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION))
    cv2.imwrite(file + ".png", out)
    json.dump({"url": url, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data), "box": box}, open(file + ".json", "w"))
    return 1


os.makedirs(out_dir, exist_ok=True)
pours = json.load(open(products_file))["pours"]
urls = sorted({u for p in pours for side in ("label", "wrong") if side in p for u in p[side]["photos"]})
with ThreadPoolExecutor(4) as pool:
    print(sum(pool.map(one, urls)), "new of", len(urls))
