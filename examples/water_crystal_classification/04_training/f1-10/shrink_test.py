"""F1-10: how accuracy falls as the crop shrinks inside the crystal's box.

Same images, folds and probes as crop_test.py (probes saved to f1-10/fold_probes.joblib).
Tests: full image, the box, centred pieces of 50/25/12% of the box area, and the four
corner quarters of the box (averaged). Every piece is widened to 2:3 before embedding.
"""
import warnings
from pathlib import Path
from types import SimpleNamespace
import joblib, numpy as np, pandas as pd, torch
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from transformers import AutoImageProcessor, AutoModel

warnings.filterwarnings("ignore", message="y_pred contains classes")
SEED, C = 42, 0.1
MODEL_ID, H, W = "facebook/dinov3-vitl16-pretrain-lvd1689m", 448, 672
import os
FULLRES = os.environ.get("FULLRES") == "1"
CACHE = Path("data/images/5K" if FULLRES else "data/images/5K_1344x896")
PROBES = Path("f1-10/fold_probes.joblib")
FILES = ["embeddings/vitl16_full_448x672.npz", "embeddings/vitl16_full_224x336.npz",
         "embeddings/vitl16_224.npz", "embeddings/vitb16_224.npz"]
VARIANTS = [("box 100%", 1.0, None), ("centre 50% area", 0.707, None),
            ("centre 25% area", 0.5, None), ("centre 12% area", 0.354, None)] + \
           [("corner 25% area", 0.5, c) for c in [(-1, -1), (1, -1), (-1, 1), (1, 1)]]

# Same images and folds as evaluate_cv.py
data = [np.load(f, allow_pickle=True) for f in FILES]
common = set.intersection(*(set(d["names"]) for d in data))
d = data[0]
keep = np.isin(d["names"], list(common))
order = np.argsort(d["names"][keep])
names, X, y = d["names"][keep][order], d["X"][keep][order], d["labels"][keep][order]
fold = np.empty(len(names), int)
for k, (_, te) in enumerate(StratifiedKFold(5, shuffle=True, random_state=SEED).split(X, y)):
    fold[te] = k
index = {n: i for i, n in enumerate(names)}

if PROBES.exists():
    probes = joblib.load(PROBES)
else:
    probes = []
    for k in range(5):
        print(f"training fold probe {k + 1}/5", flush=True)
        probes.append(make_pipeline(StandardScaler(), LogisticRegression(C=C, max_iter=3000))
                      .fit(X[fold != k], y[fold != k]))
    joblib.dump(probes, PROBES)

boxes = pd.read_csv("f1-10/boxes.csv", dtype={"label": str}).dropna()
boxes = boxes[(boxes.label != "3") & boxes.name.isin(index)].reset_index(drop=True)
prev = np.load("f1-10/crop_embeddings.npz", allow_pickle=True)
full = dict(zip(prev["names"], prev["full"]))


def sub_box(r, f, corner):
    bw, bh = r.x1 - r.x0, r.y1 - r.y0
    w, h = bw * f, bh * f
    cx, cy = (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2
    if corner:
        cx += corner[0] * (bw - w) / 2
        cy += corner[1] * (bh - h) / 2
    return SimpleNamespace(x0=cx - w / 2, y0=cy - h / 2, x1=cx + w / 2, y1=cy + h / 2)


def crop_2x3(img, r):
    iw, ih = img.size
    x0, y0, x1, y1 = r.x0 * iw, r.y0 * ih, r.x1 * iw, r.y1 * ih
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
    top = min(max(cy - bh / 2, 0), ih - bh)
    return img.crop((round(left), round(top), round(left + bw), round(top + bh))), bw * bh / (iw * ih)


device = "cuda" if torch.cuda.is_available() else "cpu"
proc = AutoImageProcessor.from_pretrained(MODEL_ID, size={"height": H, "width": W})
model = AutoModel.from_pretrained(MODEL_ID).to(device).eval()


def embed(img):
    x = proc(images=img, return_tensors="pt").to(device)
    with torch.inference_mode(), torch.autocast(device, dtype=torch.bfloat16, enabled=device == "cuda"):
        return model(**x).pooler_output.float().cpu().numpy()[0]


files = {p.name.lower(): p for p in CACHE.iterdir()}
rows = []
for i, r in enumerate(boxes.itertuples(), 1):
    img = Image.open(files[r.name.lower()]).convert("RGB")
    probe = probes[fold[index[r.name]]]
    embs, meta = [full[r.name]], [("full image", 1.0)]
    for test, f, corner in VARIANTS:
        crop, share = crop_2x3(img, sub_box(r, f, corner))
        embs.append(embed(crop))
        meta.append((test, share))
    p = probe.predict_proba(np.array(embs))
    for (test, share), t in zip(meta, probe.classes_[np.argsort(-p, 1)[:, :3]]):
        rows.append({"name": r.name, "label": r.label, "test": test, "share": share,
                     "top1": t[0], "top1_ok": t[0] == r.label, "top3_ok": r.label in t})
    if i % 50 == 0:
        print(f"embedded {i}/{len(boxes)}", flush=True)

res = pd.DataFrame(rows)
res.to_csv("f1-10/shrink_results_fullres.csv" if FULLRES else "f1-10/shrink_results.csv", index=False)

tests = ["full image", "box 100%", "centre 50% area", "centre 25% area", "centre 12% area", "corner 25% area"]
print(f"\n{'test':16} {'n':>4} {'image share':>11} {'top-1':>6} {'top-3':>6} {'balanced':>8}")
for t in tests:
    g = res[res.test == t]
    print(f"{t:16} {len(g):4} {g.share.median():11.2f} {g.top1_ok.mean():6.3f} "
          f"{g.top3_ok.mean():6.3f} {balanced_accuracy_score(g.label, g.top1):8.3f}")

print("\nper class, share of top-1 correct (corner = mean of the 4 corners):")
cols = ["full image", "box 100%", "centre 25% area", "corner 25% area"]
tab = res[res.test.isin(cols)].pivot_table(index="label", columns="test", values="top1_ok", aggfunc="mean")[cols]
tab.insert(0, "n", res[res.test == "full image"].groupby("label").size())
print(tab.round(2).to_string())
print("\n-> f1-10/shrink_results_fullres.csv" if FULLRES else "\n-> f1-10/shrink_results.csv")
