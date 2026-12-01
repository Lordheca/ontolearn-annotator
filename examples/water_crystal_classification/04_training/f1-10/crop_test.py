"""F1-10 Phase 1: crop vs full image, with the 5 folds of evaluate_cv.py.

Sampled images minus class 3 ('No crystal') and unclear boxes. Each box is widened
to 2:3 around its centre, cut from the 1344x896 cache and embedded with the
production backbone. Crop and full image are embedded here with the same code and
predicted by the probe of the fold that did not see that image.
"""
from pathlib import Path
import numpy as np, pandas as pd, torch
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from transformers import AutoImageProcessor, AutoModel

SEED, C = 42, 0.1
MODEL_ID, H, W = "facebook/dinov3-vitl16-pretrain-lvd1689m", 448, 672
CACHE = Path("data/images/5K_1344x896")
FILES = ["embeddings/vitl16_full_448x672.npz", "embeddings/vitl16_full_224x336.npz",
         "embeddings/vitl16_224.npz", "embeddings/vitb16_224.npz"]

# Same images and folds as evaluate_cv.py run on these four files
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

boxes = pd.read_csv("f1-10/boxes.csv", dtype={"label": str}).dropna()
boxes = boxes[boxes.label != "3"]
dropped = sorted(set(boxes.name) - set(index))
if dropped:
    print("not in the CV set, dropped:", dropped)
boxes = boxes[boxes.name.isin(index)].reset_index(drop=True)
print(f"CV images {len(names)} | test images {len(boxes)} in {boxes.label.nunique()} classes")


def crop_2x3(img, r):
    """Widen the box to 2:3 around its centre, keep it inside the image."""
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
    box = (round(left), round(top), round(left + bw), round(top + bh))
    return img.crop(box), bw * bh / (iw * ih)


device = "cuda" if torch.cuda.is_available() else "cpu"
proc = AutoImageProcessor.from_pretrained(MODEL_ID, size={"height": H, "width": W})
model = AutoModel.from_pretrained(MODEL_ID).to(device).eval()


def embed(img):
    x = proc(images=img, return_tensors="pt").to(device)
    with torch.inference_mode(), torch.autocast(device, dtype=torch.bfloat16, enabled=device == "cuda"):
        return model(**x).pooler_output.float().cpu().numpy()[0]


files = {p.name.lower(): p for p in CACHE.iterdir()}
full_emb, crop_emb, share = [], [], []
for i, r in enumerate(boxes.itertuples(), 1):
    img = Image.open(files[r.name.lower()]).convert("RGB")
    crop, s = crop_2x3(img, r)
    full_emb.append(embed(img))
    crop_emb.append(embed(crop))
    share.append(s)
    if i % 50 == 0:
        print(f"embedded {i}/{len(boxes)}", flush=True)
full_emb, crop_emb = np.array(full_emb), np.array(crop_emb)
np.savez("f1-10/crop_embeddings.npz", names=boxes.name.values, full=full_emb, crop=crop_emb)

res = boxes[["name", "label"]].copy()
res["fold"] = [fold[index[n]] for n in res.name]
res["crop_share"] = np.round(share, 3)
cv_hits = []
for k in range(5):
    print(f"training fold probe {k + 1}/5", flush=True)
    tr = fold != k
    clf = make_pipeline(StandardScaler(), LogisticRegression(C=C, max_iter=3000)).fit(X[tr], y[tr])
    cv_hits.append(clf.predict(X[~tr]) == y[~tr])
    sel = (res.fold == k).values
    for kind, E in (("full", full_emb), ("crop", crop_emb)):
        p = clf.predict_proba(E[sel])
        res.loc[sel, kind + "_top3"] = ["|".join(t) for t in clf.classes_[np.argsort(-p, 1)[:, :3]]]

for kind in ("full", "crop"):
    t3 = res[kind + "_top3"].str.split("|")
    res[kind + "_top1_ok"] = [t[0] == l for t, l in zip(t3, res.label)]
    res[kind + "_top3_ok"] = [l in t for t, l in zip(t3, res.label)]
res.to_csv("f1-10/crop_results.csv", index=False)

print(f"\nsanity: CV top-1 on all {len(names)} images = {np.concatenate(cv_hits).mean():.3f} (expect 0.723)")
print(f"crop covers {np.median(share):.2f} of the image (median, after widening to 2:3)\n")
for kind in ("full", "crop"):
    top1 = res[kind + "_top3"].str.split("|").str[0]
    print(f"{kind:4}  top-1 {res[kind + '_top1_ok'].mean():.3f}  top-3 {res[kind + '_top3_ok'].mean():.3f}  "
          f"balanced {balanced_accuracy_score(res.label, top1):.3f}")
a, b = res.full_top1_ok, res.crop_top1_ok
print(f"\ntop-1 per image: both right {(a & b).sum()}, full only {(a & ~b).sum()}, "
      f"crop only {(~a & b).sum()}, both wrong {(~a & ~b).sum()}")
print("-> f1-10/crop_results.csv, f1-10/crop_embeddings.npz")
