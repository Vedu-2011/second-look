"""Shows a few crops side by side with their saved box, to draw a better box by eye. Usage: python -I show-crops.py <photos.json> <crop dir> <out.jpg> <numbers...>"""
import json, os, sys
import cv2
import numpy as np
photos, crop, out = json.load(open(sys.argv[1]))["photos"], sys.argv[2], sys.argv[3]
tiles = []
for n in map(int, sys.argv[4:]):
    name = photos[n]["file"][:-4]
    image, info = cv2.imread(os.path.join(crop, name + ".png")), json.load(open(os.path.join(crop, name + ".json")))
    x0, y0, x1, y1 = map(int, info["box"])
    print(n, name, image.shape, info["box"])
    cv2.rectangle(image, (x0, y0), (x1, y1), (0, 0, 255), 1)
    for k in range(0, max(image.shape), 100):
        cv2.putText(image, str(k), (k, 12), 0, 0.4, (0, 255, 255), 1); cv2.putText(image, str(k), (0, k + 12), 0, 0.4, (0, 255, 255), 1)
        cv2.line(image, (k, 0), (k, 6), (0, 255, 255), 1); cv2.line(image, (0, k), (6, k), (0, 255, 255), 1)
    tiles.append(cv2.copyMakeBorder(image, 0, 1100 - image.shape[0], 0, 1100 - image.shape[1], cv2.BORDER_CONSTANT))
cv2.imwrite(out, np.hstack(tiles))
