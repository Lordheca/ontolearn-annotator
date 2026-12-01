"""F1-10 Phase 2: predict the class of areas drawn inside one image.

Usage: .venv/bin/python f1-10/predict_area.py IMAGE [--parent 2.4] [--expect 1.2]
Drag a box around an area, ENTER (once) after each one, c when done.
Each area is cut from the full-resolution photo two ways:
  widened: the box widened to 2:3 into the surrounding image (neighbours included)
  padded:  the tight box only, padded to 2:3 with the photo's background colour
For an image of the 5K set it uses the fold probe that never saw it, otherwise the
production probe. Per area and way: the parent's probability, the top 3 without
the parent, and the rank of --expect. All 26 probabilities are appended to
f1-10/area_predictions.csv; the numbered areas are saved as f1-10/areas_<image>.png.
"""
import argparse, csv
from datetime import datetime
from pathlib import Path
import cv2, joblib, numpy as np, torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModel

OUT = Path("f1-10/area_predictions.csv")
FILES = ["embeddings/vitl16_full_448x672.npz", "embeddings/vitl16_full_224x336.npz",
         "embeddings/vitl16_224.npz", "embeddings/vitb16_224.npz"]

ap = argparse.ArgumentParser()
ap.add_argument("image")
ap.add_argument("--parent", help="class of the crystal the areas are inside, e.g. 2.4")
ap.add_argument("--expect", help="class you expect the areas to be, e.g. 1.2")
args = ap.parse_args()

bundle = joblib.load("model/dinov3_probe_vitl16_448x672.joblib")
probe, classes = bundle["probe"], [str(c) for c in bundle["classes"]]
H, W = bundle["input_size"]

probe_label = "production probe"
name = Path(args.image).name.lower()
if Path("f1-10/fold_probes.joblib").exists():
    from sklearn.model_selection import StratifiedKFold
    data = [np.load(f, allow_pickle=True) for f in FILES]
    common = set.intersection(*(set(d["names"]) for d in data))
    if name in {n.lower() for n in common}:
        d = data[0]
        keep = np.isin(d["names"], list(common))
        order = np.argsort(d["names"][keep])
        names, X, y = d["names"][keep][order], d["X"][keep][order], d["labels"][keep][order]
        for k, (_, te) in enumerate(StratifiedKFold(5, shuffle=True, random_state=42).split(X, y)):
            if name in {n.lower() for n in names[te]}:
                probe = joblib.load("f1-10/fold_probes.joblib")[k]
                classes = [str(c) for c in probe.classes_]
                probe_label = f"fold probe {k + 1} (never saw this image)"
print(f"Using the {probe_label}", flush=True)
for code in (args.parent, args.expect):
    if code and code not in classes:
        raise SystemExit(f"{code} is not one of the classes")

src = Image.open(args.image).convert("RGB")      # full resolution, for the crops
disp = src.copy()
disp.thumbnail((1344, 1344))                     # for drawing
iw, ih = disp.size
s = src.size[0] / iw
arr = np.array(disp)
border = np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]])
bg = tuple(int(v) for v in np.median(border, axis=0))

view = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)
shown = view.copy()
cv2.namedWindow("areas", cv2.WINDOW_NORMAL)
print("Drag a box around an area and press ENTER once; repeat; press c when done.", flush=True)
rois = []
while True:
    r = cv2.selectROI("areas", shown, showCrosshair=False)
    if r[2] == 0 or r[3] == 0:
        break
    rois.append(r)
    x, y, w, h = r
    cv2.rectangle(shown, (x, y), (x + w, y + h), (0, 0, 255), 2)
    cv2.putText(shown, str(len(rois)), (x + 6, y + 30), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 255), 2)
    print(f"  area {len(rois)} saved", flush=True)
cv2.destroyAllWindows()
if not rois:
    raise SystemExit("no area drawn")


def widened(x0, y0, x1, y1):
    cx, cy, bw, bh = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    if bw < 1.5 * bh:
        bw = 1.5 * bh
    else:
        bh = bw / 1.5
    if bw > iw:
        bw, bh = iw, iw / 1.5
    if bh > ih:
        bw, bh = 1.5 * ih, ih
    left = min(max(cx - bw / 2, 0), iw - bw)
    top_ = min(max(cy - bh / 2, 0), ih - bh)
    return src.crop((round(left * s), round(top_ * s), round((left + bw) * s), round((top_ + bh) * s)))


def padded(x0, y0, x1, y1):
    box = src.crop((round(x0 * s), round(y0 * s), round(x1 * s), round(y1 * s)))
    bw, bh = box.size
    cw, ch = (bw, max(bh, round(bw / 1.5))) if bw / bh >= 1.5 else (max(bw, round(bh * 1.5)), bh)
    canvas = Image.new("RGB", (cw, ch), bg)
    canvas.paste(box, ((cw - bw) // 2, (ch - bh) // 2))
    return canvas


device = "cuda" if torch.cuda.is_available() else "cpu"
proc = AutoImageProcessor.from_pretrained(bundle["dinov3_model_id"], size={"height": H, "width": W})
model = AutoModel.from_pretrained(bundle["dinov3_model_id"]).to(device).eval()


def embed(im):
    x = proc(images=im, return_tensors="pt").to(device)
    with torch.inference_mode(), torch.autocast(device, dtype=torch.bfloat16, enabled=device == "cuda"):
        return model(**x).pooler_output.float().cpu().numpy()


def fmt(ids, p):
    return " | ".join(f"{classes[i]} {p[i]:.2f}" for i in ids)


new_file = not OUT.exists()
stamp = datetime.now().isoformat(timespec="seconds")
with OUT.open("a", newline="") as f:
    writer = csv.writer(f)
    if new_file:
        writer.writerow(["time", "image", "area", "mode", "x0", "y0", "x1", "y1", "share",
                         "parent", "expect"] + classes)
    for n, (x, y, w, h) in enumerate(rois, 1):
        share = w * h / (iw * ih)
        print(f"\nArea {n}  ({share:.1%} of the image)")
        for mode, crop in (("widened", widened(x, y, x + w, y + h)), ("padded", padded(x, y, x + w, y + h))):
            p = probe.predict_proba(embed(crop))[0]
            order = np.argsort(-p)
            line = f"  {mode:8}"
            if args.parent:
                pp = p[classes.index(args.parent)]
                line += f" parent {pp:.2f} | without parent: {fmt([i for i in order if classes[i] != args.parent][:3], p)}"
            else:
                line += f" top 3: {fmt(order[:3], p)}"
            if args.expect:
                i = classes.index(args.expect)
                line += f" | {args.expect}: {p[i]:.2f} (rank {int(np.where(order == i)[0][0]) + 1})"
            print(line)
            writer.writerow([stamp, Path(args.image).name, n, mode, round(x / iw, 4), round(y / ih, 4),
                             round((x + w) / iw, 4), round((y + h) / ih, 4), round(share, 4),
                             args.parent or "", args.expect or ""] + [round(float(v), 5) for v in p])
        cv2.rectangle(view, (int(x), int(y)), (int(x + w), int(y + h)), (0, 0, 255), 3)
        cv2.putText(view, str(n), (int(x) + 6, int(y) + 30), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 255), 2)

picture = Path(f"f1-10/areas_{Path(args.image).stem}.png")
cv2.imwrite(str(picture), view)
print(f"\n-> {OUT}, {picture}")
