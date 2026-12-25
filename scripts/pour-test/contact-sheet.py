"""For looking at the cutouts by eye. Usage: python -I contact-sheet.py <photos.json> <cut dir> <out prefix> [per sheet]"""
import json, os, sys
import cv2
import numpy as np
photos_file, cut_dir, prefix = sys.argv[1:4]
per = int(sys.argv[4]) if len(sys.argv) > 4 else 48
rows = [r for r in json.load(open(photos_file))["photos"] if "error" not in r]
W, H = 230, 200
tiles = []
for i, r in enumerate(rows):
    im = cv2.imread(os.path.join(cut_dir, r["file"]), cv2.IMREAD_UNCHANGED).astype(np.float32)
    f = min((W - 12) / im.shape[1], (H - 30) / im.shape[0])
    im = cv2.resize(im, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    tile = np.full((H, W, 3), (52, 47, 45), np.float32)
    a = im[..., 3:] / 255
    y, x = 24, (W - im.shape[1]) // 2
    tile[y:y + im.shape[0], x:x + im.shape[1]] = tile[y:y + im.shape[0], x:x + im.shape[1]] * (1 - a) + im[..., :3] * a
    tile = tile.clip(0, 255).astype(np.uint8)
    cv2.putText(tile, f"{i} s{r['solidity']} t{r['halfTurn']} {r['box'][0]}", (4, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (0, 255, 255), 1)
    tiles.append(tile)
for s in range(0, len(tiles), per):
    part = tiles[s:s + per]
    while len(part) % 8:
        part.append(np.zeros((H, W, 3), np.uint8))
    cv2.imwrite(f"{prefix}-{s // per}.jpg", np.vstack([np.hstack(part[i:i + 8]) for i in range(0, len(part), 8)]))
