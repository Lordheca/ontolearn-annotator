"""F1-10 Phase 1: draw one box around the main crystal of each sampled image.

Drag a box, ENTER or SPACE to save, c to skip. Ctrl+C in the terminal to stop;
run again to resume. Boxes are saved as fractions of the image size (0-1), so
they apply to the originals and to the 1344x896 cache alike.
"""
import csv
from pathlib import Path
import cv2
import pandas as pd

CACHE = Path("data/images/5K_1344x896")
OUT = Path("f1-10/boxes.csv")

files = {p.name.lower(): p for p in CACHE.iterdir()}
sample = pd.read_csv("f1-10/sample_200.csv", dtype=str)
done = set(pd.read_csv(OUT, dtype=str).name) if OUT.exists() else set()
todo = [r for r in sample.itertuples() if r.name not in done]

cv2.namedWindow("crop", cv2.WINDOW_NORMAL)
with OUT.open("a", newline="") as f:
    writer = csv.writer(f)
    if not done:
        writer.writerow(["name", "label", "x0", "y0", "x1", "y1"])
    for i, r in enumerate(todo, 1):
        img = cv2.imread(str(files[r.name.lower()]))
        h, w = img.shape[:2]
        print(f"{len(done) + i}/{len(sample)}  {r.name}  label {r.label}", flush=True)
        x, y, bw, bh = cv2.selectROI("crop", img, showCrosshair=False)
        if bw == 0 or bh == 0:
            print("  stopped (c pressed); run again to resume")
            break
        writer.writerow([r.name, r.label, round(x / w, 4), round(y / h, 4),
                         round((x + bw) / w, 4), round((y + bh) / h, 4)])
        f.flush()
cv2.destroyAllWindows()
print(f"done: {OUT}")
