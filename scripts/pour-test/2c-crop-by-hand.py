"""Step 1b again, for photos where the pill finder missed part of the pill: same crop, but around a box drawn by hand.

Usage: python -I 2c-crop-by-hand.py <originals dir> <crop dir> <hand-crops.json>
hand-crops.json: {name: {"original": file, "box": [x0, y0, x1, y1] in full-size pixels}}. The first crop is kept as <name>.first.png.
The original must have the hash saved with the first crop. Prints the box inside the new crop, for "2b-cut-pills.py again".
"""
import hashlib, json, os, sys
import cv2
import numpy as np

originals, crop_dir, boxes_file = sys.argv[1:4]
PILL_PX = 640             # same as 2-get-photos.py
PAD = 0.3

for name, row in json.load(open(boxes_file)).items():
    file = os.path.join(crop_dir, name)
    info = json.load(open(file + ".json"))
    data = open(os.path.join(originals, row["original"]), "rb").read()
    if hashlib.sha256(data).hexdigest() != info["sha256"]:
        raise ValueError("not the same photo: " + name)
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION)
    x0, y0, x1, y1 = row["box"]
    long = max(x1 - x0, y1 - y0)
    pad = int(PAD * long) + 32
    left, top = max(0, x0 - pad), max(0, y0 - pad)
    f = min(1.0, PILL_PX / long)
    out = cv2.resize(image[top:y1 + pad, left:x1 + pad], None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    if not os.path.exists(file + ".first.png"):
        os.rename(file + ".png", file + ".first.png")
    cv2.imwrite(file + ".png", out)
    box = [round((x0 - left) * f), round((y0 - top) * f), round((x1 - left) * f), round((y1 - top) * f)]
    json.dump({**info, "box": box}, open(file + ".json", "w"))
    print(name, box)
