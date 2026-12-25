"""Step 1c: cut the pill out of each crop with SAM 2.1 (a general cut-out model; it is not the model under test).

Usage: python -I 2b-cut-pills.py cut <crop dir> <sam dir> <cut dir> <part> <parts>     (parts can run side by side)
       python -I 2b-cut-pills.py again <crop dir> <sam dir> <cut dir> <hand-boxes.json>
       python -I 2b-cut-pills.py list <products.json> <crop dir> <cut dir> <photos.json>
The same code cuts every pill, right or wrong. Four crops share one model run. Resumable.
"again" recuts photos whose first cut went wrong: every one with solidity under 0.97, plus 4 more seen by eye (light under a
clear gel, a lost edge). Their boxes were drawn by hand, without looking up which pour or role the photo has.
SAM files: huggingface.co/onnx-community/sam2.1-hiera-base-plus-ONNX, onnx/{vision_encoder,prompt_encoder_mask_decoder}.onnx(_data)
"""
import glob, hashlib, json, os, sys
import cv2
import numpy as np

SIDE, CELL = 1024, 512
LOOSE = 0.16              # the second try uses a box this much bigger on every side
EDGE_PX = 2               # pull the edge in by this much, so no tray color comes along


def half_turn(mask):
    """How well the shape matches itself after half a turn. Whole pills score high; a lost end or a kept shadow scores low."""
    ys, xs = np.nonzero(mask)
    turned = cv2.warpAffine(mask, cv2.getRotationMatrix2D((float(xs.mean()), float(ys.mean())), 180, 1), mask.shape[::-1])
    return float((mask & turned).sum() / (mask | turned).sum())


def solid(mask):
    """The biggest piece, holes filled, tiny notches closed."""
    contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return None, 0.0
    edge = max(contours, key=cv2.contourArea)
    hull = cv2.convexHull(edge)
    solidity = cv2.contourArea(edge) / max(1.0, cv2.contourArea(hull))
    out = np.zeros(mask.shape, np.uint8)
    cv2.drawContours(out, [hull if solidity > 0.96 else edge], -1, 1, -1)
    return out, solidity


def save_cut(image, info, tries, file):
    best = None
    for name, score, mask in tries:
        mask, solidity = solid(mask)
        if mask is None or mask.sum() < 500:
            continue
        turn = half_turn(mask)
        if best is None or score * turn > best[0] + 0.02:
            best = (score * turn, name, score, turn, solidity, mask)
    if best is None:
        raise ValueError("no pill in " + file)
    _, name, score, turn, solidity, mask = best
    size = 2 * EDGE_PX + 1
    mask = cv2.erode(mask * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    edge = max(contours, key=cv2.contourArea)
    long, short = sorted(cv2.minAreaRect(edge)[1], reverse=True)
    x, y, w, h = cv2.boundingRect(edge)
    m = 8
    y0, y1, x0, x1 = max(0, y - m), y + h + m, max(0, x - m), x + w + m
    rgba = np.dstack([image, cv2.GaussianBlur(mask, (0, 0), 1.2)])[y0:y1, x0:x1]
    cv2.imwrite(file + ".png", rgba)
    facts = {"longPx": round(long, 1), "shortPx": round(short, 1), "solidity": round(solidity, 3), "halfTurn": round(turn, 3),
             "score": round(float(score), 3), "box": name, "cutSha256": hashlib.sha256(open(file + ".png", "rb").read()).hexdigest()}
    keep = {k: info[k] for k in ("url", "sha256", "bytes")}
    json.dump({**keep, "file": os.path.basename(file) + ".png", **facts}, open(file + ".json", "w"))


def cut_all(crop_dir, sam_dir, cut_dir, part, parts):
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    encoder = ort.InferenceSession(os.path.join(sam_dir, "vision_encoder.onnx"), options)
    decoder = ort.InferenceSession(os.path.join(sam_dir, "prompt_encoder_mask_decoder.onnx"), options)
    mean, spread = np.array([0.485, 0.456, 0.406], np.float32), np.array([0.229, 0.224, 0.225], np.float32)
    os.makedirs(cut_dir, exist_ok=True)
    files = sorted(f[:-5] for f in glob.glob(os.path.join(crop_dir, "*.json")))
    groups = [files[i:i + 4] for i in range(0, len(files), 4)][part::parts]
    for group in groups:
        names = [os.path.join(cut_dir, os.path.basename(f)) for f in group]
        if all(os.path.exists(n + ".json") for n in names):
            continue
        sheet = np.full((SIDE, SIDE, 3), 150, np.uint8)
        placed = []
        for i, f in enumerate(group):
            image, info = cv2.imread(f + ".png"), json.load(open(f + ".json"))
            h, w = image.shape[:2]
            s = CELL / max(h, w)
            tile = cv2.resize(image, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
            ox, oy = i % 2 * CELL, i // 2 * CELL
            sheet[oy:oy + tile.shape[0], ox:ox + tile.shape[1]] = tile
            placed.append((image, info, s, ox, oy))
        x = (cv2.cvtColor(sheet, cv2.COLOR_BGR2RGB).astype(np.float32) / 255 - mean) / spread
        seen = encoder.run(None, {"pixel_values": x.transpose(2, 0, 1)[None]})
        for (image, info, s, ox, oy), name in zip(placed, names):
            h, w = image.shape[:2]
            bx0, by0, bx1, by1 = info["box"]
            grow = LOOSE * max(bx1 - bx0, by1 - by0)
            tries = []
            for label, g in (("tight", 0.0), ("loose", grow)):
                box = np.array([max(0, bx0 - g) * s + ox, max(0, by0 - g) * s + oy, min(w, bx1 + g) * s + ox, min(h, by1 + g) * s + oy], np.float32)
                middle = np.array([(bx0 + bx1) / 2 * s + ox, (by0 + by1) / 2 * s + oy], np.float32)
                scores, masks = decoder.run(None, {"input_points": middle[None, None, None], "input_labels": np.ones((1, 1, 1), np.int64),
                                                   "input_boxes": box[None, None], **{f"image_embeddings.{i}": seen[i] for i in range(3)}})[:2]
                logits = cv2.resize(masks[0, 0, 0], (SIDE, SIDE), interpolation=cv2.INTER_CUBIC)[oy:oy + round(h * s), ox:ox + round(w * s)]
                tries.append((label, scores[0, 0, 0], cv2.resize(logits, (w, h), interpolation=cv2.INTER_CUBIC) > 0))
            save_cut(image, info, tries, name)
    print("part", part, "done:", len(groups), "groups")


def smooth(mask, box):
    """Keep to the hand box, drop thin scraps, close the outline. Every pill recut here is convex but for two small notches."""
    grow = 0.02 * (box[2] - box[0])
    keep = np.zeros(mask.shape, np.uint8)
    keep[int(max(0, box[1] - grow)):int(box[3] + grow), int(max(0, box[0] - grow)):int(box[2] + grow)] = 1
    size = int(0.12 * (box[2] - box[0])) | 1
    opened = cv2.morphologyEx(mask.astype(np.uint8) & keep, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    out = np.zeros(mask.shape, np.uint8)
    contours, _ = cv2.findContours(opened, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if contours:
        cv2.drawContours(out, [cv2.convexHull(max(contours, key=cv2.contourArea))], -1, 1, -1)
    return out > 0


def cut_again(crop_dir, sam_dir, cut_dir, boxes_file):
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    encoder = ort.InferenceSession(os.path.join(sam_dir, "vision_encoder.onnx"), options)
    decoder = ort.InferenceSession(os.path.join(sam_dir, "prompt_encoder_mask_decoder.onnx"), options)
    mean, spread = np.array([0.485, 0.456, 0.406], np.float32), np.array([0.229, 0.224, 0.225], np.float32)
    for name, box in json.load(open(boxes_file)).items():
        image, info = cv2.imread(os.path.join(crop_dir, name + ".png")), json.load(open(os.path.join(crop_dir, name + ".json")))
        h, w = image.shape[:2]
        s = SIDE / max(h, w)
        sheet = np.full((SIDE, SIDE, 3), 150, np.uint8)
        tile = cv2.resize(image, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
        sheet[:tile.shape[0], :tile.shape[1]] = tile
        x = (cv2.cvtColor(sheet, cv2.COLOR_BGR2RGB).astype(np.float32) / 255 - mean) / spread
        seen = encoder.run(None, {"pixel_values": x.transpose(2, 0, 1)[None]})
        scaled = np.array(box, np.float32) * s
        middle = np.array([(scaled[0] + scaled[2]) / 2, (scaled[1] + scaled[3]) / 2], np.float32)
        scores, masks = decoder.run(None, {"input_points": middle[None, None, None], "input_labels": np.ones((1, 1, 1), np.int64),
                                           "input_boxes": scaled[None, None], **{f"image_embeddings.{i}": seen[i] for i in range(3)}})[:2]
        tries = []
        for i in range(masks.shape[2]):
            logits = cv2.resize(masks[0, 0, i], (SIDE, SIDE), interpolation=cv2.INTER_CUBIC)[:round(h * s), :round(w * s)]
            tries.append(("hand", scores[0, 0, i], smooth(cv2.resize(logits, (w, h), interpolation=cv2.INTER_CUBIC) > 0, box)))
        save_cut(image, info, tries, os.path.join(cut_dir, name))
        print(name, [round(float(v), 3) for v in scores[0, 0]], flush=True)


def list_all(products_file, crop_dir, cut_dir, photos_file):
    pours = json.load(open(products_file))["pours"]
    urls = sorted({u for p in pours for side in ("label", "wrong") if side in p for u in p[side]["photos"]})
    rows = [json.load(open(os.path.join(cut_dir, hashlib.sha256(u.encode()).hexdigest()[:16] + ".json"))) for u in urls]
    json.dump({"photos": rows}, open(photos_file, "w"), indent=1)
    print(len(rows), "photos listed")


if sys.argv[1] == "cut":
    cut_all(*sys.argv[2:5], int(sys.argv[5]), int(sys.argv[6]))
elif sys.argv[1] == "again":
    cut_again(*sys.argv[2:6])
else:
    list_all(*sys.argv[2:6])
