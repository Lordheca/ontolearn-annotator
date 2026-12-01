"""F1-10: review the drawn boxes, smallest first. k keep, u unclear, q quit."""
from pathlib import Path
import cv2
import pandas as pd

CACHE = Path("data/images/5K_1344x896")
OUT = Path("f1-10/boxes.csv")
COLS = ["x0", "y0", "x1", "y1"]

files = {p.name.lower(): p for p in CACHE.iterdir()}
b = pd.read_csv(OUT, dtype=str)
xy = b[COLS].astype(float)
order = ((xy.x1 - xy.x0) * (xy.y1 - xy.y0)).dropna().sort_values().index

cv2.namedWindow("review", cv2.WINDOW_NORMAL)
for n, i in enumerate(order, 1):
    r = b.loc[i]
    img = cv2.imread(str(files[r["name"].lower()]))
    h, w = img.shape[:2]
    x0, y0, x1, y1 = (float(r[c]) for c in COLS)
    cv2.rectangle(img, (int(x0 * w), int(y0 * h)), (int(x1 * w), int(y1 * h)), (0, 0, 255), 3)
    print(f"{n}/{len(order)}  {r['name']}  label {r['label']}   k keep / u unclear / q quit", flush=True)
    cv2.imshow("review", img)
    key = 0
    while key not in (ord("k"), ord("u"), ord("q")):
        key = cv2.waitKey(0) & 0xFF
    if key == ord("q"):
        break
    if key == ord("u"):
        b.loc[i, COLS] = None
        b.to_csv(OUT, index=False)
        print("  marked unclear")
cv2.destroyAllWindows()
print(f"unclear now: {b.x0.isna().sum()}")
